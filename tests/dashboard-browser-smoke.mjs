import { spawn } from "node:child_process";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import assert from "node:assert/strict";

// Isolated local UI test using Chrome's debugging protocol and development storage.
const base = "http://127.0.0.1:3221";
const chromePath = process.env.CHROME_PATH || "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe";
const profile = await mkdtemp(join(tmpdir(), "postfly-browser-smoke-"));
const server = spawn(process.execPath, ["node_modules/next/dist/bin/next", "dev", "--hostname", "127.0.0.1", "--port", "3221"], {
  env: { ...process.env, NODE_ENV: "development", DATABASE_URL: "", FIREBASE_PROJECT_ID: "",
    FIREBASE_WEB_API_KEY: "", NEXT_PUBLIC_BASE_URL: base, NEXT_PUBLIC_APP_URL: base,
    SESSION_SIGNING_SECRET: "isolated-browser-test", ENCRYPTION_MASTER_KEY: "isolated-browser-test",
    RESEND_API_KEY: "", SMTP_USER: "", SMTP_PASS: "", EMAIL_USER: "", EMAIL_PASS: "" },
  stdio: "ignore"
});
const chrome = spawn(chromePath, ["--headless=new", "--disable-gpu", "--no-first-run",
  "--no-default-browser-check", "--disable-background-networking", "--window-size=1440,900", "--remote-debugging-port=0",
  "--user-data-dir=" + profile, "about:blank"], { stdio: "ignore", windowsHide: true });
let socket;
let inspectPage;
async function until(fn, label, attempts = 160) {
  for (let i = 0; i < attempts; i++) {
    try { const result = await fn(); if (result) return result; } catch {}
    await delay(500);
  }
  throw new Error("Timed out: " + label);
}
try {
  await until(async () => (await fetch(base + "/login")).ok, "local server");
  const signup = await fetch(base + "/api/auth/signup", { method: "POST",
    headers: { "Content-Type": "application/json", origin: base },
    body: JSON.stringify({ name: "Browser Tester", email: "browser@example.test", password: "RiverStone!2026" }) });
  assert.equal(signup.status, 201);
  const port = await until(async () => (await readFile(join(profile, "DevToolsActivePort"), "utf8")).split("\n")[0], "Chrome debugger");
  const target = await until(async () => (await (await fetch("http://127.0.0.1:" + port + "/json/list")).json())
    .find(t => t.type === "page"), "Chrome page");
  socket = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((resolve, reject) => { socket.onopen = resolve; socket.onerror = reject; });
  let sequence = 0;
  const pending = new Map();
  const exceptions = [];
  socket.onmessage = event => {
    const message = JSON.parse(event.data);
    if (message.id && pending.has(message.id)) {
      const { resolve, reject } = pending.get(message.id);
      pending.delete(message.id);
      message.error ? reject(new Error(message.error.message)) : resolve(message.result);
    }
    if (message.method === "Runtime.exceptionThrown") exceptions.push(message.params.exceptionDetails.text);
  };
  function send(method, params = {}) {
    const id = ++sequence;
    return new Promise((resolve, reject) => {
      pending.set(id, { resolve, reject });
      socket.send(JSON.stringify({ id, method, params }));
    });
  }
  async function evaluate(expression) {
    const result = await send("Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true });
    if (result.exceptionDetails) throw new Error(result.exceptionDetails.text);
    return result.result.value;
  }
  inspectPage = () => evaluate("JSON.stringify({path:location.pathname, text:document.body.innerText.slice(0,700)})");
  await send("Runtime.enable");
  await send("Page.enable");
  await send("Network.enable");
  for (const cookie of signup.headers.getSetCookie()) {
    const pair = cookie.split(";")[0];
    const index = pair.indexOf("=");
    await send("Network.setCookie", { url: base, name: pair.slice(0, index), value: pair.slice(index + 1) });
  }
  for (const [path, heading] of [
    ["/dashboard", "Welcome back, Browser"], ["/business-profile", "Business Profile"],
    ["/ai-marketing", "AI Marketing Hub"], ["/crm", "Lead CRM"],
    ["/lead-automation", "Lead Automation"], ["/accounts", "Social Channels"],
    ["/google-ads", "Google Ads"], ["/gmb", "Google My Business Suite"]
  ]) {
    await send("Page.navigate", { url: base + path });
    await until(() => evaluate("location.pathname === " + JSON.stringify(path) + " && document.readyState === 'complete' && document.body.innerText.toLowerCase().includes(" +
      JSON.stringify(heading.toLowerCase()) + ")"), path + " heading", 60);
    console.log("Rendered", path);
    if (path === "/dashboard" && process.env.BROWSER_SMOKE_SCREENSHOT) {
      await delay(1500);
      const screenshot = await send("Page.captureScreenshot", { format: "png" });
      await writeFile(process.env.BROWSER_SMOKE_SCREENSHOT, Buffer.from(screenshot.data, "base64"));
    }
  }
  await send("Page.navigate", { url: base + "/crm" });
  await until(() => evaluate("!!document.querySelector('input[name=name]')"), "CRM form");
  await until(() => evaluate("Object.keys(document.querySelector('input[name=name]').form).some(k=>k.startsWith('__reactProps') && typeof document.querySelector('input[name=name]').form[k].onSubmit==='function')"), "hydrated CRM form");
  await evaluate("(() => {" +
    "const set = (selector, value) => { const input = document.querySelector(selector);" +
    "Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(input, value);" +
    "input.dispatchEvent(new Event('input', { bubbles: true })); };" +
    "set('input[name=name]', 'Browser Lead'); set('input[name=email]', 'lead@example.test');" +
    "document.querySelector('input[name=name]').form.requestSubmit(); })()");
  await until(() => evaluate("document.body.innerText.includes('Lead saved.') && document.body.innerText.includes('Browser Lead')"), "saved CRM lead");
  await evaluate("(() => {const notes=document.querySelector('textarea[placeholder=Notes]');" +
    "const date=notes.form.querySelector('input[type=datetime-local]');" +
    "Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype,'value').set.call(notes,'Call back');" +
    "notes.dispatchEvent(new Event('input',{bubbles:true}));" +
    "Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(date,'2020-04-01T10:30');" +
    "date.dispatchEvent(new Event('input',{bubbles:true}));})()");
  await evaluate("document.querySelector('textarea[placeholder=Notes]').form.requestSubmit()");
  await until(()=>evaluate("fetch('/api/marketing/leads?due=1').then(r=>r.json()).then(d=>d.items?.[0]?.notes==='Call back')"),"persisted notes and follow-up",20);
  await evaluate("document.querySelector('main a[href=\"/crm/follow-ups\"]').click()");
  await until(()=>evaluate("location.pathname==='/crm/follow-ups' && document.querySelector('textarea[placeholder=Notes]')?.value==='Call back'"),"follow-up queue");
  await send("Page.reload",{ignoreCache:true});
  await until(()=>evaluate("document.querySelector('textarea[placeholder=Notes]')?.value==='Call back'"),"reloaded notes");
  await evaluate("(()=>{const s=document.querySelector('textarea[placeholder=Notes]').form.querySelector('select');s.value='Converted';s.dispatchEvent(new Event('change',{bubbles:true}));})()");
  await evaluate("document.querySelector('textarea[placeholder=Notes]').form.requestSubmit()");
  await until(()=>evaluate("document.body.innerText.includes('No follow-ups due.')"),"converted lead removed from queue",30);
  console.log("Follow-up queue, notes reload and conversion passed.");
  assert.ok(await evaluate("Promise.all([document.fonts.load('400 16px Inter'),document.fonts.load('700 24px \"Plus Jakarta Sans\"')]).then(fonts=>fonts.every(f=>f.length>0))"),"bundled fonts");
  await send("Emulation.setDeviceMetricsOverride",{width:390,height:844,deviceScaleFactor:1,mobile:true});
  await delay(500);
  assert.ok(await evaluate("document.documentElement.scrollWidth<=innerWidth"),"mobile CRM width");
  await evaluate("document.querySelector('button[aria-label=\"Open menu\"]').click()");
  await until(()=>evaluate("Array.from(document.querySelectorAll('button[aria-label=\"Close sidebar\"]')).some(b=>b.offsetWidth>0)"),"mobile drawer",10);
  await evaluate("Array.from(document.querySelectorAll('aside a[href=\"/business-profile\"]')).find(a=>a.offsetWidth).click()");
  await until(()=>evaluate("location.pathname==='/business-profile' && !!document.querySelector('main form')"),"mobile navigation");
  assert.ok(await evaluate("document.documentElement.scrollWidth<=innerWidth"),"mobile profile width");
  console.log("Bundled fonts, mobile CRM, drawer and profile navigation passed.");
  await send("Emulation.clearDeviceMetricsOverride");
  assert.equal(await evaluate("fetch('/api/post',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({title:'Calendar test',campaignName:'Summer',publishMode:'draft',accountIds:[]})}).then(r=>r.ok)"),true,"create draft");
  await send("Page.navigate",{url:base+"/calendar"});
  await until(()=>evaluate("document.querySelectorAll('[data-date]').length===42"),"month calendar");
  assert.ok(await evaluate("document.querySelector('select[aria-label=\"Filter by campaign\"]').innerText.includes('Summer')"),"campaign from saved draft");
  await evaluate("(()=>{const p=document.querySelector('button[title=\"Calendar test\"]');p.dispatchEvent(new DragEvent('dragstart',{bubbles:true,dataTransfer:new DataTransfer()}))})()");
  await delay(300);
  await evaluate("Array.from(document.querySelectorAll('[data-date]')).at(-1).dispatchEvent(new DragEvent('drop',{bubbles:true,cancelable:true}))");
  await until(()=>evaluate("!!document.querySelector('form[role=dialog]')"),"drop confirmation",10);
  await evaluate("document.querySelector('form[role=dialog]').requestSubmit()");
  await until(()=>evaluate("document.querySelector('main [role=alert]')?.innerText.includes('future time')"),"missing durable storage rejected",20);
  await until(()=>evaluate("document.querySelector('button[title=\"Calendar test\"]')?.innerText.includes('Draft')"),"failed scheduling preserved draft",10);
  console.log("Campaign draft, drag and drop confirmation and scheduling rejection passed.");
  for(const [mode,count] of [["Week",7],["Day",1],["Month",42]]) {
    await evaluate("Array.from(document.querySelectorAll('main button')).find(b=>b.innerText==="+JSON.stringify(mode)+").click()");
    await until(()=>evaluate("document.querySelectorAll('[data-date]').length==="+count),mode,10);
  }
  const chosen=await evaluate("Array.from(document.querySelectorAll('main a[href^=\"/publisher?date=\"]')).at(-1).closest('[data-date]').dataset.date");
  await evaluate("Array.from(document.querySelectorAll('main a[href^=\"/publisher?date=\"]')).at(-1).click()");
  await until(()=>evaluate("location.pathname==='/publisher' && Array.from(document.querySelectorAll('input[type=date]')).some(i=>i.value==="+JSON.stringify(chosen)+")"),"publisher date");
  console.log("Calendar month, week, day and date handoff passed.");
  assert.deepEqual(exceptions, [], "uncaught browser exceptions");
  console.log("Browser CRM submission passed.");
} catch (error) {
  console.error(error.message);
  if (inspectPage) console.error(await inspectPage().catch(() => "Page unavailable"));
  process.exitCode = 1;
} finally {
  socket?.close();
  chrome.kill();
  server.kill();
  await delay(1000);
  await rm(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 500 }).catch(() => {});
}
