import { spawn } from "node:child_process";
import assert from "node:assert/strict";
import { setTimeout as delay } from "node:timers/promises";
// Isolated development-only smoke test. No external provider credentials are used.
const base="http://127.0.0.1:3218";
const server=spawn(process.execPath,["node_modules/next/dist/bin/next","dev","--hostname","127.0.0.1","--port","3218"],{
  env:{...process.env,NODE_ENV:"development",DATABASE_URL:"",FIREBASE_PROJECT_ID:"",FIREBASE_WEB_API_KEY:"",
    NEXT_PUBLIC_BASE_URL:base,NEXT_PUBLIC_APP_URL:base,SESSION_SIGNING_SECRET:"isolated-dev-smoke-test",
    ENCRYPTION_MASTER_KEY:"isolated-dev-smoke-test",RESEND_API_KEY:"",SMTP_USER:"",SMTP_PASS:"",EMAIL_USER:"",EMAIL_PASS:"",
    GEMINI_API_KEY:"",CRON_SECRET:""},
  stdio:["ignore","pipe","pipe"]
});
let output="",cookie="";
server.stdout.on("data",c=>output=(output+c).slice(-5000));
server.stderr.on("data",c=>output=(output+c).slice(-5000));
async function call(path,body) {
  const res=await fetch(base+path,{method:body?"POST":"GET",redirect:"manual",
    headers:{...(cookie?{cookie}:{}),...(body?{"Content-Type":"application/json",origin:base}:{})},
    ...(body?{body:JSON.stringify(body)}:{})});
  const received=res.headers.getSetCookie?.() || [];
  if(received.length) {
    const jar=new Map(cookie.split("; ").filter(Boolean).map(v=>[v.split("=")[0],v]));
    for(const value of received) {const part=value.split(";")[0]; jar.set(part.split("=")[0],part);}
    cookie=[...jar.values()].join("; ");
  }
  return res;
}
try {
  let ready=false;
  for(let i=0;i<240;i++) {
    if(server.exitCode!==null) throw new Error("Dev server exited.");
    try { await fetch(base+"/login"); ready=true; break; } catch { await delay(500); }
  }
  if(!ready) throw new Error("Dev server did not start.");
  const signup=await call("/api/auth/signup",{name:"Smoke Tester",email:"smoke@example.test",password:"RiverStone!2026"});
  assert.equal(signup.status,201,"signup");
  const me=await call("/api/auth/me");
  if(me.status!==200) throw new Error("Session: "+JSON.stringify(await me.json())+"; cookie names: "+cookie.split("; ").map(v=>v.split("=")[0]).join(","));
  const profile=await call("/api/marketing/profile",{name:"Smoke Business",timezone:"Asia/Kolkata",approved:true});
  assert.equal(profile.status,200,"save business profile");
  const lead=await call("/api/marketing/lead",{name:"Test Lead",email:"lead@example.test",phone:"1234567890"});
  assert.equal(lead.status,201,"create lead");
  const leadId=(await lead.json()).id;
  const update=await call("/api/marketing/lead",{id:leadId,status:"Contacted",notes:"Local test",assignee:"",followUpAt:"2027-01-01T10:00:00Z"});
  assert.equal(update.status,200,"update lead");
  const rule=await call("/api/lead-automation",{name:"Follow-up",trigger:"created",status:"New",action:"follow_up",hours:24,enabled:true});
  assert.equal(rule.status,201,"create automation rule");
  for(const path of ["/api/marketing/profile","/api/marketing/overview?days=30","/api/marketing/agents",
    "/api/lead-automation","/api/marketing/plans","/api/workspace-team/members","/api/analytics","/api/gmb/accounts"]) {
    const res=await call(path); assert.equal(res.status,200,path);
  }
  const missingPlan=await call("/api/marketing/plans",{runId:"missing-run",itemIndex:0});
  assert.equal(missingPlan.status,404,"cannot save an unknown campaign recommendation");
  for(const path of ["/dashboard","/business-profile","/ai-marketing","/crm","/lead-automation","/accounts","/publisher","/calendar",
    "/analytics","/ads","/google-ads","/gmb","/team","/billing"]) {
    const res=await call(path); assert.equal(res.status,200,path); console.log(path,res.status);
  }
  const leads=await call("/api/marketing/leads");
  assert.equal(leads.status,200);
  assert.ok((await leads.json()).items.some(l=>l.email==="lead@example.test" && l.status==="Contacted" && l.notes==="Local test"));
  const due=await call("/api/marketing/lead",{id:leadId,status:"Contacted",notes:"Call tomorrow",assignee:"",followUpAt:"2020-01-01T10:00:00Z"});
  assert.equal(due.status,200);
  const dueList=await (await call("/api/marketing/leads?due=1&source=Manual&owner=unassigned")).json();
  assert.equal(dueList.total,1);
  assert.equal(dueList.employees[0].total,1);
  assert.equal(dueList.items[0].notes,"Call tomorrow");
  assert.equal((await call("/api/marketing/assign",{ids:[leadId],assignee:"unknown"})).status,400);
  assert.equal((await (await call("/api/marketing/assign",{ids:[leadId],assignee:""})).json()).updated,1);
  await call("/api/marketing/lead",{id:leadId,status:"Converted",notes:"Done",assignee:"",followUpAt:"2020-01-01T10:00:00Z"});
  assert.equal((await (await call("/api/marketing/leads?due=1")).json()).total,0);
  assert.equal((await (await call("/api/marketing/leads")).json()).campaigns[0].converted,1);
  cookie="";
  const second=await call("/api/auth/signup",{name:"Second Tester",email:"second@example.test",password:"MountainLake!2026"});
  assert.equal(second.status,201,"second workspace");
  const isolated=await call("/api/marketing/leads");
  assert.equal(isolated.status,200);
  assert.equal((await isolated.json()).items.length,0,"workspace isolation");
  assert.equal((await (await call("/api/marketing/assign",{ids:[leadId],assignee:""})).json()).updated,0);
  console.log("Authenticated development dashboard and CRM smoke passed.");
} catch(e) {
  console.error(e.message); console.error(output); process.exitCode=1;
} finally { server.kill(); }
