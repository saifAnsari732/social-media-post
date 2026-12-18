import { spawn } from "node:child_process";
import assert from "node:assert/strict";
import { setTimeout as delay } from "node:timers/promises";

const port=3217;
const base="http://127.0.0.1:"+port;
const server=spawn(process.execPath,["node_modules/next/dist/bin/next","start","--hostname","127.0.0.1","--port",String(port)],{
  env:{...process.env,DATABASE_URL:"",FIREBASE_PROJECT_ID:"test-project",FIREBASE_WEB_API_KEY:"test-key",
    NEXT_PUBLIC_BASE_URL:base,NEXT_PUBLIC_APP_URL:base,CRON_SECRET:"",SESSION_SIGNING_SECRET:"local-smoke-test-only"},
  stdio:["ignore","pipe","pipe"]
});
let output="";
server.stdout.on("data",c=>output=(output+c).slice(-4000));
server.stderr.on("data",c=>output=(output+c).slice(-4000));
try {
  let ready=false;
  for(let i=0;i<80;i++) {
    if(server.exitCode!==null) throw new Error("Server exited: "+output);
    try { await fetch(base+"/firebase-login"); ready=true; break; } catch { await delay(250); }
  }
  if(!ready) throw new Error("Server did not start: "+output);
  for(const [path,status] of [
    ["/firebase-login",200],["/login?legacy=1",200],["/business-profile",200],["/ai-marketing",200],["/crm",200],
    ["/api/auth/firebase/config",200],["/api/marketing/profile",401],["/api/marketing/leads",401],
    ["/api/cron/marketing",401],["/api/cron/social",401]
  ]) {
    const response=await fetch(base+path,{redirect:"manual"});
    assert.equal(response.status,status,path);
    console.log(path,response.status);
  }
  const bad=await fetch(base+"/api/auth/firebase",{method:"POST",headers:{"Content-Type":"application/json",origin:"https://untrusted.example"},body:"{}"});
  assert.equal(bad.status,403);
  const storage=await fetch(base+"/api/auth/firebase",{method:"POST",headers:{"Content-Type":"application/json",origin:base},body:JSON.stringify({action:"login",email:"test@example.com"})});
  assert.equal(storage.status,503);
  console.log("Origin and missing MongoDB checks passed.");
} finally { server.kill(); }
