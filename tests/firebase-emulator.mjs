import test from "node:test";
import assert from "node:assert/strict";
import { initializeApp,deleteApp } from "firebase-admin/app";
import { getAuth } from "firebase-admin/auth";
import { createHmac, randomUUID } from "node:crypto";
import { MongoClient } from "mongodb";
import { deleteApp as deleteClientApp, initializeApp as initializeClientApp } from "firebase/app";
import { connectAuthEmulator, getAuth as getClientAuth, GoogleAuthProvider, signInWithCredential } from "firebase/auth";
import { TRIAL_DURATION_MS, workspaceAccess } from "../lib/billing/accessPolicy.mjs";

const origin=process.env.TEST_BASE_URL;
assert.match(origin,/^http:\/\/127\.0\.0\.1:\d+$/);
assert.equal(process.env.FIREBASE_AUTH_EMULATOR_HOST,"127.0.0.1:19099");
assert.equal(process.env.FIREBASE_PROJECT_ID,"demo-postflyr");

test("signup OTP is single-use and creates a verified Firebase session", async () => {
  assert.match(process.env.TEST_MONGO_URL || "", /^mongodb:\/\/127\.0\.0\.1:\d+\//);
  const mongo = await MongoClient.connect(process.env.TEST_MONGO_URL);
  const email = randomUUID() + "@example.test";
  const otp = "482761";
  const otpHash = createHmac("sha256", Buffer.from(process.env.SESSION_SIGNING_SECRET, "hex"))
    .update("firebase-signup-otp:" + email + ":" + otp).digest("hex");
  const post = (action, data = {}) => fetch(origin + "/api/auth/firebase", {
    method: "POST", headers: { origin, "Content-Type": "application/json" },
    body: JSON.stringify({ action, email, ...data })
  });
  try {
    // Seed only the isolated test database. No email is sent.
    await mongo.db("postfly").collection("firebase_signup_otps").insertOne({
      email, otpHash, otpHashVersion: 2, attempts: 0, verified: false, expiresAt: Date.now() + 60000
    });
    assert.equal((await post("verify_signup_otp", { otp: "000000" })).status, 400);
    const results = await Promise.all([
      post("verify_signup_otp", { otp }), post("verify_signup_otp", { otp })
    ]);
    assert.deepEqual(results.map(r => r.status).sort(), [200, 400]);
    const proof = await results.find(r => r.ok).json();
    const signup = await post("complete_signup", {
      name: "OTP Test User", password: "739251", verificationToken: proof.verificationToken
    });
    assert.equal(signup.status, 200);
    const cookie = signup.headers.getSetCookie().map(c => c.split(";")[0]).join("; ");
    const me = await fetch(origin + "/api/auth/me", { headers: { cookie } });
    assert.equal(me.status, 200);
    const meUser = (await me.json()).user;
    assert.equal(meUser.email, email);
    assert.equal(meUser.plan, "5-Day Trial");
    const dbUser = await mongo.db("postfly").collection("users").findOne({ email });
    assert.equal(dbUser.plan, "5-Day Trial");
    assert.equal(dbUser.isPaid, undefined);
    assert.ok(Number.isFinite(Date.parse(dbUser.trialStartDate)));
    assert.ok(Math.abs(Date.now() - Date.parse(dbUser.trialStartDate)) < 60_000);
    assert.equal(workspaceAccess(dbUser, Date.parse(dbUser.trialStartDate) + TRIAL_DURATION_MS - 1).allowed, true);
    assert.equal(workspaceAccess(dbUser, Date.parse(dbUser.trialStartDate) + TRIAL_DURATION_MS).allowed, false);
    const billing = await fetch(origin + "/api/billing/status", { headers: { cookie } });
    assert.equal(billing.status, 200);
    const billingData = await billing.json();
    assert.equal(billingData.currentPlan, "5-Day Trial");
    assert.equal(billingData.isPaid, false);
    assert.equal(billingData.trialStartDate, dbUser.trialStartDate);
    const login = await post("login", { password: "739251" });
    assert.equal(login.status, 200);
    const loginCookie = login.headers.getSetCookie().map(c => c.split(";")[0]).join("; ");
    const loggedIn = await fetch(origin + "/api/auth/me", { headers: { cookie: loginCookie } });
    assert.equal(loggedIn.status, 200);
    assert.equal((await loggedIn.json()).user.email, email);
    assert.equal((await post("login", { password: "739252" })).status, 401);
    assert.equal((await post("complete_signup", {
      name: "OTP Test User", password: "739251", verificationToken: proof.verificationToken
    })).status, 400);
  } finally {
    await mongo.close();
  }
});

test("Firebase Google sign-in creates a Postflyr session for the verified email", async () => {
  const app = initializeClientApp({ apiKey: "demo-key", projectId: "demo-postflyr" });
  const auth = getClientAuth(app);
  const mongo = await MongoClient.connect(process.env.TEST_MONGO_URL);
  connectAuthEmulator(auth, "http://127.0.0.1:19099", { disableWarnings: true });

  try {
    const subject = randomUUID();
    const email = `google-${subject}@example.test`;
    const credential = GoogleAuthProvider.credential(JSON.stringify({
      sub: subject, email, email_verified: true, name: "Postflyr OAuth Test"
    }));
    const { user } = await signInWithCredential(auth, credential);
    const idToken = await user.getIdToken();
    assert.equal((await user.getIdTokenResult()).signInProvider, "google.com");

    const exchange = (address) => fetch(origin + "/api/auth/firebase", {
      method: "POST",
      headers: { origin, "Content-Type": "application/json" },
      body: JSON.stringify({ action: "token", email: address, idToken })
    });
    assert.equal((await exchange("other@example.test")).status, 403);
    // Google popup users do not need to type an email into the form.
    const login = await fetch(origin + "/api/auth/firebase", {
      method: "POST",
      headers: { origin, "Content-Type": "application/json" },
      body: JSON.stringify({ action: "token", idToken })
    });
    assert.equal(login.status, 200);

    const cookie = login.headers.getSetCookie().map(value => value.split(";")[0]).join("; ");
    const session = await fetch(origin + "/api/auth/me", { headers: { cookie } });
    assert.equal(session.status, 200);
    const account = (await session.json()).user;
    assert.equal(account.email, email);
    assert.equal(account.plan, "5-Day Trial");
    const stored = await mongo.db("postfly").collection("users").findOne({ email });
    assert.equal(stored.firebaseUid, user.uid);
    assert.equal(stored.plan, "5-Day Trial");
    assert.ok(Math.abs(Date.now() - Date.parse(stored.trialStartDate)) < 60_000);
    const repeat = await exchange(email);
    assert.equal(repeat.status, 200);
    const afterRepeat = await mongo.db("postfly").collection("users").find({ email }).toArray();
    assert.equal(afterRepeat.length, 1);
    assert.equal(afterRepeat[0].trialStartDate, stored.trialStartDate);
  } finally {
    await deleteClientApp(app);
    await mongo.close();
  }
});

test("Firebase verification, Postflyr session binding, disablement and refresh rejection",async()=>{
  const app=initializeApp({projectId:"demo-postflyr"});
  const admin=getAuth(app);
  const email=randomUUID()+"@example.test",password=randomUUID()+"!Aa9";
  const headers={origin,"Content-Type":"application/json"};
  const post=(path,body,cookie="")=>fetch(origin+path,{method:"POST",headers:{...headers,cookie},body:JSON.stringify(body)});
  const signIn=async()=>{
    const response=await fetch("http://127.0.0.1:19099/identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=demo-key",
      {method:"POST",headers,body:JSON.stringify({email,password,returnSecureToken:true})});
    assert.equal(response.status,200);
    return (await response.json()).idToken;
  };
  try {
    const signup=await post("/api/auth/firebase",{action:"signup",email,password,name:"Test Firebase"});
    assert.equal(signup.status,200);
    const user=await admin.getUserByEmail(email);
    const codes=async()=> (await (await fetch("http://127.0.0.1:19099/emulator/v1/projects/demo-postflyr/oobCodes")).json()).oobCodes;
    const exchange=(idToken,address=email)=>post("/api/auth/firebase",{action:"token",email:address,idToken});
    assert.equal((await exchange(await signIn())).status,403);
    const verify=(await codes()).find(c=>c.email===email && c.requestType==="VERIFY_EMAIL");
    assert.ok(verify);
    const verified=await fetch("http://127.0.0.1:19099/identitytoolkit.googleapis.com/v1/accounts:update?key=demo-key",
      {method:"POST",headers,body:JSON.stringify({oobCode:verify.oobCode})});
    assert.equal(verified.status,200);
    assert.equal((await post("/api/auth/firebase",{action:"reset",email})).status,200);
    assert.ok((await codes()).some(c=>c.email===email && c.requestType==="PASSWORD_RESET"));
    const token=await signIn();
    assert.equal((await exchange(token,"other@example.test")).status,403);
    const login=await exchange(token);
    assert.equal(login.status,200);
    const cookie=login.headers.getSetCookie().map(c=>c.split(";")[0]).join("; ");
    const me=()=>fetch(origin+"/api/auth/me",{headers:{cookie}});
    const current=await me();
    assert.equal(current.status,200);
    assert.equal((await current.json()).user.email,email);
    const read=async path=>{
      const r=await fetch(origin+path,{headers:{cookie}});
      assert.equal(r.status,200,path);
      return r.json();
    };
    const write=async(path,body,status=200)=>{
      const r=await post(path,body,cookie);
      assert.equal(r.status,status,path);
      return r.json();
    };
    await write("/api/marketing/profile",{name:"Demo store",timezone:"Asia/Kolkata",approved:true});
    assert.equal((await read("/api/marketing/profile")).profile.name,"Demo store");
    const failed=await write("/api/marketing/run",{agent:"campaign",question:"Create a campaign"},409);
    assert.equal(failed.error,"Gemini is not configured.");
    const agents=await read("/api/marketing/agents");
    assert.equal(agents.used,0,"failed AI runs must refund credits");
    assert.equal(agents.history[0].status,"failed");
    for(const action of ["follow_up","notify"]) await write("/api/lead-automation",{
      name:action,trigger:"created",action,hours:24,enabled:true,status:"New"
    },201);
    const lead=await write("/api/marketing/lead",{name:"Customer",email:"customer@example.test"},201);
    await write("/api/marketing/lead",{name:"Duplicate",email:"customer@example.test"},409);
    const cron=async()=>{
      const response=await fetch(origin+"/api/cron/lead-automation",{headers:{authorization:"Bearer "+process.env.CRON_SECRET}});
      assert.equal(response.status,200);
      return (await response.json()).processed;
    };
    assert.equal(await cron(),1);
    assert.equal(await cron(),0);
    const queue=await read("/api/marketing/leads");
    assert.equal(queue.total,1);
    assert.equal(queue.items[0].id,lead.id);
    assert.ok(Date.parse(queue.items[0].followUpAt)>Date.now());
    assert.equal((await read("/api/lead-automation")).notifications.length,1);
    await write("/api/marketing/lead",{id:lead.id,status:"Converted",notes:"Confirmed",assignee:"",followUpAt:null});
    assert.equal((await read("/api/marketing/leads")).items[0].notes,"Confirmed");
    assert.equal((await read("/api/marketing/overview")).converted,1);
    assert.equal((await post("/api/auth/signup",{email,password,name:"Test User"})).status,409);
    // Test POST /api/tenant/delete fresh Firebase re-authentication path (missing token 401, wrong user token 401, fresh matching token 200)
    const delFailNoTok = await post("/api/tenant/delete",{confirmationPhrase:"DELETE MY ORGANIZATION"},cookie);
    assert.equal(delFailNoTok.status,401);
    const email2 = randomUUID() + "@example.test";
    await post("/api/auth/firebase",{action:"signup",email:email2,password,name:"Other User"});
    const verify2=(await codes()).find(c=>c.email===email2 && c.requestType==="VERIFY_EMAIL");
    assert.ok(verify2);
    await fetch("http://127.0.0.1:19099/identitytoolkit.googleapis.com/v1/accounts:update?key=demo-key",
      {method:"POST",headers,body:JSON.stringify({oobCode:verify2.oobCode})});
    const otherSignIn=await fetch("http://127.0.0.1:19099/identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=demo-key",
      {method:"POST",headers,body:JSON.stringify({email:email2,password,returnSecureToken:true})});
    const otherIdToken=(await otherSignIn.json()).idToken;
    const delFailWrongUser = await post("/api/tenant/delete",{confirmationPhrase:"DELETE MY ORGANIZATION",firebaseIdToken:otherIdToken},cookie);
    assert.equal(delFailWrongUser.status,401);
    const freshDelTok = await signIn();
    const delOrg = await post("/api/tenant/delete",{confirmationPhrase:"DELETE MY ORGANIZATION",firebaseIdToken:freshDelTok},cookie);
    assert.equal(delOrg.status,200);
    assert.equal((await me()).status,401);
    await admin.updateUser(user.uid,{disabled:true});
    assert.equal((await me()).status,401);
    assert.equal((await post("/api/auth/refresh",{},cookie)).status,401);
    assert.equal((await exchange(token)).status,401);
  }finally{await deleteApp(app);}
});
