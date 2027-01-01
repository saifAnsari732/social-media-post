import { MongoMemoryServer } from "mongodb-memory-server-core";
import { spawn } from "node:child_process";
import { randomBytes, createHmac } from "node:crypto";
import assert from "node:assert/strict";
import { setTimeout as delay } from "node:timers/promises";
import { createServer } from "node:net";
import { once } from "node:events";
import { access } from "node:fs/promises";

await access((process.env.POSTFLY_BUILD_DIR || ".next") + "/BUILD_ID");
const firebase=process.argv.includes("--firebase");
if(firebase && process.env.FIREBASE_AUTH_EMULATOR_HOST!=="127.0.0.1:19099")
  throw Error("Run npm run test:firebase to start the isolated authentication emulator.");
const mongo=await MongoMemoryServer.create({instance:{ip:"127.0.0.1"}});
let server;
try {
  const listener=createServer().listen(0,"127.0.0.1");
  await once(listener,"listening");
  const port=listener.address().port;
  listener.close();
  await once(listener,"close");
  const base="http://127.0.0.1:"+port;
  const env={...process.env,DATABASE_URL:mongo.getUri("postfly"),SOCIAL_TEST_MONGODB:mongo.getUri(),
    NODE_ENV:"production",RUN_LIVE_SECURITY_TESTS:"1",TEST_BASE_URL:base,
    NEXT_PUBLIC_APP_URL:base,NEXT_PUBLIC_BASE_URL:base,APP_URL:base,
    SESSION_SIGNING_SECRET:randomBytes(32).toString("hex"), ENCRYPTION_MASTER_KEY:randomBytes(32).toString("hex"),
    SCHEDULE_DISPATCH_SECRET:randomBytes(32).toString("hex"),
    META_APP_SECRET: randomBytes(32).toString("hex"),
    META_WEBHOOK_VERIFY_TOKEN: randomBytes(32).toString("hex"),
    INSTAGRAM_WEBHOOK_VERIFY_TOKEN: randomBytes(32).toString("hex"),
    RAZORPAY_WEBHOOK_SECRET:randomBytes(32).toString("hex"),
    RAZORPAY_KEY_ID:"rzp_test_fixture",RAZORPAY_KEY_SECRET:randomBytes(32).toString("hex"),
    FIREBASE_PROJECT_ID:"",FIREBASE_WEB_API_KEY:"",RESEND_API_KEY:"",SMTP_USER:"",SMTP_PASS:"",
    EMAIL_USER:"",EMAIL_PASS:"",GEMINI_API_KEY:"",CRON_SECRET:randomBytes(32).toString("hex"),CORS_ALLOWED_ORIGINS:base};
  async function run(args,environment=env){
    const child=spawn(process.execPath,args,{env:environment,stdio:"inherit"});
    const [code]=await once(child,"exit");
    if(code!==0)throw Error(args.join(" ")+" failed");
  }
  if(firebase) Object.assign(env,{FIREBASE_PROJECT_ID:"demo-postflyr",FIREBASE_WEB_API_KEY:"demo-key",
    FIREBASE_CLIENT_EMAIL:"",FIREBASE_PRIVATE_KEY:"",GCLOUD_PROJECT:"demo-postflyr"});
  await run(["social/migrate.mjs"]);
  await run(["social/migrate.mjs"]);
  await run(["--test","social/tests/mongo.test.mjs"],{...env,DATABASE_URL:""});
  server=spawn(process.execPath,["node_modules/next/dist/bin/next","start","--hostname","127.0.0.1","--port",String(port)],{env,stdio:"inherit"});
  for(let i=0;i<90;i++){
    if(server.exitCode!==null) throw Error("Local server failed to start.");
    if(await fetch(base+"/login").then(r=>r.ok).catch(()=>false))break;
    if(i===89)throw Error("Local server readiness timeout.");
    await delay(500);
  }
  for (const [channel, token, wrong] of [
    ["facebook", env.META_WEBHOOK_VERIFY_TOKEN, env.INSTAGRAM_WEBHOOK_VERIFY_TOKEN],
    ["instagram", env.INSTAGRAM_WEBHOOK_VERIFY_TOKEN, env.META_WEBHOOK_VERIFY_TOKEN]
  ]) {
    const url = base + "/api/webhook/" + channel;
    const challenge = value => fetch(url + "?hub.mode=subscribe&hub.challenge=007&hub.verify_token=" + value);
    assert.equal((await challenge(wrong)).status, 403);
    assert.equal(await (await challenge(token)).text(), "007");
    const body = JSON.stringify({ object: channel === "facebook" ? "page" : channel, entry: [] });
    const signature = "sha256=" + createHmac("sha256", env.META_APP_SECRET).update(body).digest("hex");
    const send = payload => fetch(url, { method: "POST", body: payload, headers: { "x-hub-signature-256": signature } });
    assert.equal((await send(body + " ")).status, 401);
    assert.equal((await send(body)).status, 200);
  }
  assert.equal((await fetch(base + "/api/super-admin/integrations")).status, 401);
  console.log("Webhook challenge, raw signatures and diagnostic authentication passed.");
  for (const path of ["/register", "/signup"]) {
    const redirect = await fetch(base + path, { redirect: "manual" });
    const target = new URL(redirect.headers.get("location"), base);
    if (redirect.status !== 307 || target.pathname !== (firebase ? "/firebase-login" : "/login") ||
        target.searchParams.get("mode") !== "signup") throw Error("Registration handoff failed.");
  }
  await run(["--test",firebase?"tests/firebase-emulator.mjs":"tests/security.test.mjs"],{
    ...env,DATABASE_URL:"",TEST_MONGO_URL:mongo.getUri("postfly")
  });
  if (!firebase) await run(["--test","tests/razorpay.test.mjs"],{...env,DATABASE_URL:"",TEST_MONGO_URL:mongo.getUri("postfly")});
  if (!firebase) await run(["--test","tests/trial-http.test.mjs"],{...env,DATABASE_URL:"",TEST_MONGO_URL:mongo.getUri("postfly")});
  if (!firebase) await run(["--test","tests/ai-providers-http.test.mjs"],{...env,DATABASE_URL:"",TEST_MONGO_URL:mongo.getUri("postfly")});
  if (!firebase) await run(["--test","tests/workspace-http.test.mjs"],{...env,DATABASE_URL:"",TEST_MONGO_URL:mongo.getUri("postfly")});
  await run(["--test","tests/client-deletion-http.test.mjs"],{...env,DATABASE_URL:"",TEST_MONGO_URL:mongo.getUri("postfly")});
} finally {
  if(server && server.exitCode===null) {const exit=once(server,"exit");server.kill();await exit;}
  await mongo.stop();
}
