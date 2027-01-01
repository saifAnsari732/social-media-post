import test from "node:test";
import assert from "node:assert/strict";
import { MongoClient } from "mongodb";
import { randomUUID } from "node:crypto";
import { hashPasswordArgon2id as hashPassword } from "../lib/security/password.js";
import { initializeApp, deleteApp } from "firebase-admin/app";
import { getAuth } from "firebase-admin/auth";

const base = process.env.TEST_BASE_URL, mongo = process.env.TEST_MONGO_URL;
test("Super Admin client deletion cleans MongoDB and Firebase with confirmation and role enforcement", { skip: !base || !mongo }, async () => {
  assert.match(base,/^http:\/\/127\.0\.0\.1:\d+$/);
  assert.match(mongo,/^mongodb:\/\/127\.0\.0\.1:\d+\//);
  const firebase = process.env.FIREBASE_AUTH_EMULATOR_HOST;
  if (firebase) assert.equal(firebase,"127.0.0.1:19099");
  const app = firebase ? initializeApp({projectId:"demo-postflyr"},"deletion-test") : null;
  const connection = await MongoClient.connect(mongo);
  try {
    const db=connection.db("postfly"), suffix=randomUUID(), password="739251";
    const adminId="delete-admin-"+suffix, clientId="delete-client-"+suffix, org="delete-org-"+suffix;
    const email=suffix+"@example.test";
    const fb=app ? await getAuth(app).createUser({email,password,emailVerified:true}) : null;
    await db.collection("users").insertMany([
      {userId:adminId,email:"admin-"+email,name:"Deletion administrator",role:"admin",status:"Active",passwordHash:await hashPassword(password),emailVerified:true},
      {userId:clientId,email,name:"Delete test client",role:"user",status:"Active",organizationId:org,...(fb?{firebaseUid:fb.uid}:{})}
    ]);
    await db.collection("organizations").insertOne({organizationId:org,ownerUserId:clientId,status:"Active",name:"Deletion fixture"});
    await db.collection("organization_memberships").insertOne({organizationId:org,userId:clientId,status:"Active",role:"org_owner"});
    await db.collection("workspaces").insertOne({organizationId:org,workspaceId:"ws-"+suffix});
    await db.collection("crm_leads").insertOne({organizationId:org,name:"fixture"});
    await db.collection("accounts").insertOne({userId:clientId,organizationId:org,platform:"facebook"});
    const login=await fetch(base+"/api/auth/login",{method:"POST",headers:{"Content-Type":"application/json",origin:base},body:JSON.stringify({email:"admin-"+email,password})});
    assert.equal(login.status,200,await login.clone().text());
    const cookie=login.headers.getSetCookie().map(c=>c.split(";")[0]).join("; ");
    const headers={cookie,origin:base,"Content-Type":"application/json"};
    const remove=(target,confirmationPhrase,cookieHeaders=headers)=>fetch(base+"/api/super-admin/users",{method:"DELETE",headers:cookieHeaders,body:JSON.stringify({targetUserId:target,confirmationPhrase})});
    assert.equal((await remove(clientId,"DELETE "+clientId,{origin:base,"Content-Type":"application/json"})).status,401);
    assert.equal((await remove(adminId,"DELETE "+adminId)).status,403);
    assert.equal((await remove(clientId,"wrong")).status,400);
    const preview=await fetch(base+"/api/super-admin/users?deletionPreview=true&userId="+clientId,{headers});
    assert.equal(preview.status,200);
    assert.equal((await preview.json()).organizations.length,1);
    const result=await remove(clientId,"DELETE "+clientId);
    assert.equal(result.status,200,await result.clone().text());
    assert.equal(await db.collection("users").findOne({userId:clientId}),null);
    for(const name of ["organizations","accounts","crm_leads","workspaces","organization_memberships"])
      assert.equal(await db.collection(name).countDocuments({organizationId:org}),0,name);
    if(fb) await assert.rejects(getAuth(app).getUser(fb.uid),e=>e.code==="auth/user-not-found");
    assert.equal((await remove(clientId,"DELETE "+clientId)).status,200);
    assert.ok(await db.collection("users").findOne({userId:adminId}));
  } finally { await connection.close(); if(app) await deleteApp(app); }
});
