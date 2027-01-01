import { spawn } from "node:child_process";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import assert from "node:assert/strict";
import { MongoMemoryServer } from "mongodb-memory-server-core";
import { MongoClient } from "mongodb";

// Isolated local UI test using Chrome's debugging protocol and development storage.
const portNumber = String(Number(process.env.POSTFLYR_UI_TEST_PORT || 3221));
const base = "http://127.0.0.1:" + portNumber;
const chromePath = process.env.CHROME_PATH || "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe";
const profile = await mkdtemp(join(tmpdir(), "postfly-browser-smoke-"));
const mongo = await MongoMemoryServer.create({ instance: { ip: "127.0.0.1" } });
const server = spawn(process.execPath, ["node_modules/next/dist/bin/next", "start", "--hostname", "127.0.0.1", "--port", portNumber], {
  env: { ...process.env, NODE_ENV: "production", DATABASE_URL: mongo.getUri("postfly"), FIREBASE_PROJECT_ID: "",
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
  await until(async () => (await fetch(base + "/login", { signal: AbortSignal.timeout(3000) })).ok, "local server");
  const signup = await fetch(base + "/api/auth/signup", { method: "POST",
    headers: { "Content-Type": "application/json", origin: base },
    body: JSON.stringify({ name: "Browser Tester", email: "browser@example.test", password: "RiverStone!2026" }) });
  assert.equal(signup.status, 201, "isolated signup: " + (signup.ok ? "" : await signup.text()));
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
      const timer = setTimeout(() => {
        pending.delete(id);
        reject(new Error("Browser did not respond to " + method));
      }, 15000);
      pending.set(id, {
        resolve: value => { clearTimeout(timer); resolve(value); },
        reject: error => { clearTimeout(timer); reject(error); }
      });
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
    ["/google-ads", "Google Ads"], ["/gmb", "Google Business Profile"],
    ["/onboarding", "Get started with Postflyr"], ["/settings", "AI providers"]
  ]) {
    await send("Page.navigate", { url: base + path });
    await until(() => evaluate("location.pathname === " + JSON.stringify(path) + " && document.readyState === 'complete' && document.body.innerText.toLowerCase().includes(" +
      JSON.stringify(heading.toLowerCase()) + ")"), path + " heading", 60);
    console.log("Rendered", path);
    if (path === "/onboarding") {
      await until(() => evaluate("document.body.innerText.includes('Setup progress') && !document.body.innerText.includes('Loading setup…')"), "onboarding data loaded");
      await evaluate("Array.from(document.querySelectorAll('button')).find(b=>b.textContent.trim()==='Skip').click()");
      await until(() => evaluate("document.body.innerText.includes('Skipped · resume anytime')"), "onboarding skip saved");
      await send("Page.reload");
      await until(() => evaluate("document.body.innerText.includes('Skipped · resume anytime')"), "onboarding progress restored");
    }
    if (path === "/settings") {
      await until(() => evaluate("document.body.innerText.includes('Per-Task Provider Routing') && !!Array.from(document.querySelectorAll('button')).find(b=>b.textContent.includes('Save Task Routing'))"), "AI settings loaded");
    }
    if (path === "/dashboard") {
      await until(() => evaluate("!document.body.innerText.includes('Loading activity…') && !document.body.innerText.includes('Loading channels…') && !!document.querySelector('.overview-page .pf-metric') && !document.querySelector('.overview-page [aria-busy=true]')"), "dashboard data loaded");
      for (const width of [360, 768, 1024, 1440, 1920]) {
        await send("Emulation.setDeviceMetricsOverride", { width, height: 900, deviceScaleFactor: 1, mobile: width === 360 });
        await delay(250);
        assert.ok(await evaluate("document.documentElement.scrollWidth <= innerWidth"), "dashboard overflow at " + width);
        if (process.env.BROWSER_SMOKE_SCREENSHOT && [360, 1440].includes(width)) {
          const shot = await send("Page.captureScreenshot", { format: "png" });
          await writeFile(process.env.BROWSER_SMOKE_SCREENSHOT.replace(".png", "-" + width + ".png"), Buffer.from(shot.data, "base64"));
        }
      }
      await send("Emulation.clearDeviceMetricsOverride");
      console.log("Dashboard responsive widths passed.");
    }
    if (path === "/dashboard" && process.env.BROWSER_SMOKE_SCREENSHOT) {
      await until(() => evaluate("!document.body.innerText.includes('Loading activity…') && !document.body.innerText.includes('Loading channels…') && !document.querySelector('.overview-page [aria-busy=true]')"), "dashboard data loaded");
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
  await evaluate("sessionStorage.setItem('postflyr_media_handoff',JSON.stringify({title:'Library video',mediaUrl:'https://example.invalid/video',mediaType:'video'}))");
  await send("Page.navigate",{url:base+"/publisher"});
  await until(()=>evaluate("location.pathname==='/publisher' && document.querySelector('input[aria-label=\"Post title or video headline\"]')?.value==='Library video' && !!document.querySelector('video')"),"media library handoff");
  assert.equal(await evaluate("document.body.innerText.includes('Editing Mode Active')"),false,"library media creates a new post");
  console.log("Media library handoff passed.");
  assert.equal(await evaluate(`fetch('/api/templates',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({name:'Browser template',category:'Product',platform:'Instagram',previewText:'Reusable browser caption'})}).then(r=>r.status)`), 201, "save workspace template");
  await send("Page.navigate", { url: base + "/templates" });
  await until(() => evaluate("Array.from(document.querySelectorAll('h3')).some(h=>h.textContent==='Browser template')"), "workspace template loaded");
  await evaluate(`(()=>{const h=Array.from(document.querySelectorAll('h3')).find(h=>h.textContent==='Browser template');Array.from(h.closest('.bg-white.rounded-2xl').querySelectorAll('button')).find(b=>b.textContent.includes('Use Template')).click()})()`);
  await until(() => evaluate("location.pathname==='/publisher' && document.querySelector('[aria-label=\"Post caption\"]')?.value==='Reusable browser caption'"), "template composer handoff");
  console.log("Workspace template composer handoff passed.");
  const suggestedAt = new Date(Date.now() + 2 * 86400000).toISOString();
  await send("Page.navigate", { url: base + "/publisher?at=" + encodeURIComponent(suggestedAt) });
  await until(() => evaluate(`(()=>{const d=new Date(${JSON.stringify(suggestedAt)});const local=new Date(+d-d.getTimezoneOffset()*60000).toISOString();return location.pathname==='/publisher' && document.querySelector('input[aria-label="Schedule date"]')?.value===local.slice(0,10) && document.querySelector('input[aria-label="Schedule time"]')?.value===local.slice(11,16)})()`), "suggested posting window handoff");
  console.log("Suggested posting window handoff passed.");
  assert.equal(await evaluate("fetch('/api/post',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({title:'Calendar test',campaignName:'Summer',publishMode:'draft',accountIds:[]})}).then(r=>r.ok)"),true,"create draft");
  await send("Page.navigate",{url:base+"/calendar"});
  await until(()=>evaluate("document.querySelectorAll('[data-date]').length===42"),"month calendar");
  assert.ok(await evaluate("document.querySelector('select[aria-label=\"Filter by campaign\"]').innerText.includes('Summer')"),"campaign from saved draft");
  await evaluate("(()=>{const p=document.querySelector('button[title=\"Calendar test\"]');p.dispatchEvent(new DragEvent('dragstart',{bubbles:true,dataTransfer:new DataTransfer()}))})()");
  await delay(300);
  await evaluate("Array.from(document.querySelectorAll('[data-date]')).at(-1).dispatchEvent(new DragEvent('drop',{bubbles:true,cancelable:true}))");
  await until(()=>evaluate("!!document.querySelector('form[role=dialog]')"),"drop confirmation",10);
  await until(()=>evaluate("document.querySelector('form[role=dialog]')?.contains(document.activeElement)"),"dialog initial focus",10);
  await send("Input.dispatchKeyEvent", { type: "keyDown", key: "Tab", code: "Tab", windowsVirtualKeyCode: 9, modifiers: 8 });
  await send("Input.dispatchKeyEvent", { type: "keyUp", key: "Tab", code: "Tab", windowsVirtualKeyCode: 9, modifiers: 8 });
  assert.ok(await evaluate("document.querySelector('form[role=dialog]').contains(document.activeElement)"), "dialog focus trap");
  await send("Input.dispatchKeyEvent", { type: "keyDown", key: "Escape", code: "Escape", windowsVirtualKeyCode: 27 });
  await send("Input.dispatchKeyEvent", { type: "keyUp", key: "Escape", code: "Escape", windowsVirtualKeyCode: 27 });
  await until(()=>evaluate("!document.querySelector('form[role=dialog]')"),"escape closes dialog",10);
  await evaluate("document.querySelector('button[title=\"Calendar test\"]').click()");
  await until(()=>evaluate("!!document.querySelector('form[role=dialog]')"),"reopen schedule",10);
  await evaluate("document.querySelector('form[role=dialog]').requestSubmit()");
  await until(()=>evaluate("!!document.querySelector('[role=alert]')"),"schedule rejection visible",20);
  assert.match(await evaluate("document.querySelector('[role=alert]').innerText"), /ImageKit|worker is not configured|Select at least one publishing account/);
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
  if (process.env.BROWSER_SMOKE_ALL_PAGES) {
    const issues = [];
    const controls = [];
    for (const path of ["/accounts", "/social", "/inbox", "/comments", "/posts", "/publisher", "/calendar",
      "/media", "/analytics", "/rules", "/ai-marketing", "/ai-marketing/assistant", "/ads", "/google-ads", "/ad-leads",
      "/crm", "/gmb", "/business-profile", "/content-safety", "/team", "/billing", "/settings", "/profile",
      "/templates", "/lead-automation"]) {
      await send("Page.navigate", { url: base + path });
      try {
        await until(() => evaluate("location.pathname===" + JSON.stringify(path) + " && document.readyState==='complete' && !!document.querySelector('main h1')"), path + " heading", 120);
        if (path === "/ad-leads") {
          await until(() => evaluate("Array.from(document.querySelectorAll('button')).some(b=>b.textContent==='Manage webhooks')"), "webhook controls");
          await evaluate("Array.from(document.querySelectorAll('button')).find(b=>b.textContent==='Manage webhooks').click()");
          await until(() => evaluate("document.body.innerText.includes('Connect a Meta Ads account with an accessible Page first.')"), "disconnected Meta state");
          assert.equal(await evaluate("Array.from(document.querySelectorAll('button')).filter(b=>b.textContent.includes('Enable daily sync')&&b.disabled).length"), 2);
          assert.equal(await evaluate("fetch('/api/webhook-logs').then(r=>r.status)"), 403, "logs require an admin");
        }
        if (process.env.BROWSER_SMOKE_CONTROL_AUDIT) {
          const items = await evaluate(`Array.from(document.querySelectorAll('main button, main a[href], main input, main select, main textarea')).filter(el =>
            el.getClientRects().length && getComputedStyle(el).visibility !== 'hidden' &&
            (!el.closest('details:not([open])') || !!el.closest('summary'))).map(el => ({
              tag: el.tagName.toLowerCase(), type: el.getAttribute('type'),
              name: (el.getAttribute('aria-label') || el.getAttribute('title') || (el.labels && Array.from(el.labels).map(l=>{const c=l.cloneNode(true);c.querySelectorAll('input,select,textarea,button').forEach(n=>n.remove());return c.textContent;}).join(' ')) || el.innerText || '').trim().slice(0,120),
              href: el.getAttribute('href'), disabled: !!el.disabled
            }))`);
          controls.push({ path, items });
        }
        for (const width of [360, 768, 1024, 1440, 1920]) {
          await send("Emulation.setDeviceMetricsOverride", { width, height: 900, deviceScaleFactor: 1, mobile: width === 360 });
          await delay(100);
          if (!await evaluate("document.documentElement.scrollWidth<=innerWidth")) issues.push(path + " overflow at " + width);
          if (path === "/ad-leads" && [360, 1440].includes(width) && process.env.BROWSER_SMOKE_SCREENSHOT) {
            const shot = await send("Page.captureScreenshot", { format: "png" });
            await writeFile(process.env.BROWSER_SMOKE_SCREENSHOT.replace(".png", "-leads-" + width + ".png"), Buffer.from(shot.data, "base64"));
          }
        }
      } catch (e) { issues.push(path + ": " + e.message); }
      await send("Emulation.clearDeviceMetricsOverride");
      console.log("Checked", path);
    }
    await send("Page.navigate", { url: base + "/ai-assistant" });
    await until(() => evaluate("location.pathname==='/ai-marketing/assistant' && !!document.querySelector('main h1')"), "AI assistant redirect", 120);
    assert.deepEqual(issues, [], "page layout issues");
    if (process.env.BROWSER_SMOKE_CONTROL_AUDIT) {
      await writeFile(process.env.BROWSER_SMOKE_CONTROL_AUDIT, JSON.stringify(controls, null, 2));
      console.log("Control inventory saved.");
    }
  }
  // Exercise the privileged UI with an account created only in this temporary database.
  const adminEmail = "browser-admin@example.test";
  const adminSignup = await fetch(base + "/api/auth/signup", { method: "POST",
    headers: { "Content-Type": "application/json", origin: base },
    body: JSON.stringify({ name: "Browser Admin", email: adminEmail, password: "RiverStone!2026" }) });
  assert.equal(adminSignup.status, 201, "isolated admin fixture");
  const fixtureDb = await MongoClient.connect(mongo.getUri("postfly"));
  try {
    const promoted = await fixtureDb.db("postfly").collection("users").updateOne(
      { email: adminEmail }, { $set: { role: "super_admin", totpPendingSecretEncrypted: "pending-fixture",
        totpPendingBackupCodes: ["fixture-hash"] } });
    assert.equal(promoted.modifiedCount, 1);
  } finally { await fixtureDb.close(); }
  const adminLogin = await fetch(base + "/api/auth/login", { method: "POST",
    headers: { "Content-Type": "application/json", origin: base },
    body: JSON.stringify({ email: adminEmail, password: "RiverStone!2026" }) });
  assert.equal(adminLogin.status, 200, "isolated admin login");
  const adminCookies = adminLogin.headers.getSetCookie().map(c => c.split(";")[0]).join("; ");
  const adminUsers = await (await fetch(base + "/api/admin/users", { headers: { Cookie: adminCookies } })).json();
  const fixtureUser = adminUsers.users.find(u => u.email === adminEmail);
  assert.ok(fixtureUser);
  assert.equal(fixtureUser.totpPendingSecretEncrypted, undefined);
  assert.equal(fixtureUser.totpPendingBackupCodes, undefined);
  for (const updates of [{ firebaseUid: "injected" }, { role: null }, { "role.x": "admin" }]) {
    const response = await fetch(base + "/api/admin/users", { method: "PATCH",
      headers: { Cookie: adminCookies, Origin: base, "Content-Type": "application/json" },
      body: JSON.stringify({ targetUserId: fixtureUser.userId, updates }) });
    assert.equal(response.status, 400, "reject unsafe admin update");
  }
  for (const cookie of adminLogin.headers.getSetCookie()) {
    const pair = cookie.split(";")[0], index = pair.indexOf("=");
    await send("Network.setCookie", { url: base, name: pair.slice(0, index), value: pair.slice(index + 1) });
  }
  await send("Page.navigate", { url: base + "/super-admin" });
  await until(() => evaluate("document.body.innerText.includes('Admin Overview') && document.body.innerText.includes('Security Center')"), "super admin navigation");
  for (const tab of ["User Management", "Organizations & Tenants", "Security Center", "Admin Overview"]) {
    await evaluate("Array.from(document.querySelectorAll('button')).find(b=>b.textContent.includes(" + JSON.stringify(tab) + ")).click()");
    await delay(350);
    assert.ok(await evaluate("document.body.innerText.includes(" + JSON.stringify(tab) + ")"), tab);
  }
  for (const width of [360, 768, 1024, 1440, 1920]) {
    await send("Emulation.setDeviceMetricsOverride", { width, height: 900, deviceScaleFactor: 1, mobile: width === 360 });
    await delay(150);
    assert.ok(await evaluate("document.documentElement.scrollWidth<=innerWidth"), "super admin overflow at " + width);
  }
  await send("Emulation.clearDeviceMetricsOverride");
  await send("Page.navigate", { url: base + "/super-admin/ai-credits" });
  await until(() => evaluate("location.pathname==='/super-admin/ai-credits' && document.body.innerText.includes('AI Credit')"), "admin AI credits");
  await send("Page.navigate", { url: base + "/admin" });
  await until(() => evaluate("location.pathname==='/admin' && document.body.innerText.includes('System Admin Control Center')"), "server-authorized admin dashboard");
  await send("Page.navigate", { url: base + "/webhook-logs" });
  await until(() => evaluate("document.body.innerText.includes('No matching events in recent activity.')"), "admin webhook empty state");
  await evaluate("document.querySelector('select[aria-label=\"Filter webhook channel\"]').focus()");
  await send("Input.dispatchKeyEvent", { type: "keyDown", key: "ArrowDown", windowsVirtualKeyCode: 40 });
  await send("Input.dispatchKeyEvent", { type: "keyUp", key: "ArrowDown", windowsVirtualKeyCode: 40 });
  assert.equal(await evaluate("document.querySelector('select[aria-label=\"Filter webhook channel\"]').value"), "facebook");
  await evaluate("Array.from(document.querySelectorAll('main button')).find(b=>b.textContent.trim()==='Refresh').click()");
  await until(() => evaluate("document.body.innerText.includes('Last checked') && !!document.querySelector('section[aria-busy=false]')"), "webhook refresh");
  for (const width of [360, 768, 1024, 1440, 1920]) {
    await send("Emulation.setDeviceMetricsOverride", { width, height: 900, deviceScaleFactor: 1, mobile: width === 360 });
    await delay(150);
    assert.ok(await evaluate("document.documentElement.scrollWidth<=innerWidth"), "webhook log overflow at " + width);
  }
  console.log("Admin webhook logs, permission, keyboard filter and refresh passed.");
  console.log("Super admin navigation, responsive widths and AI credits passed.");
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
  await mongo.stop();
  await rm(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 500 }).catch(() => {});
}
