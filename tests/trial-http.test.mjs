import test from "node:test";
import assert from "node:assert/strict";
import { MongoClient } from "mongodb";

const base=process.env.TEST_BASE_URL;
const mongo=process.env.TEST_MONGO_URL;
test("expired trial blocks workspace APIs and pages while billing remains available", {skip:!base || !mongo}, async () => {
  const client=await MongoClient.connect(mongo);
  try {
    const email="trial-"+Date.now()+"@example.test";
    const signup=await fetch(base+"/api/auth/signup",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({name:"Trial Tester",email,password:"739251"})});
    assert.equal(signup.status,201);
    const cookie=signup.headers.getSetCookie().map(c=>c.split(";")[0]).join("; ");
    const db=client.db("postfly");
    const user=await db.collection("users").findOne({email});
    assert.ok(user);
    assert.equal((await fetch(base+"/api/analytics",{headers:{cookie}})).status,200);
    await db.collection("users").updateOne({_id:user._id},{$set:{trialStartDate:new Date(Date.now()-6*86400000).toISOString()}});
    for (const path of ["/api/analytics","/api/accounts","/api/marketing/profile","/api/rules"]) {
      assert.equal((await fetch(base+path,{headers:{cookie}})).status,402,path);
    }
    assert.equal((await fetch(base+"/api/billing/status",{headers:{cookie}})).status,200);
    assert.equal((await fetch(base+"/api/auth/me",{headers:{cookie}})).status,200);
    const page=await fetch(base+"/dashboard",{headers:{cookie},redirect:"manual"});
    if ([302,303,307,308].includes(page.status)) {
      assert.match(page.headers.get("location") || "",/billing/);
    } else {
      const html=await page.text();
      assert.match(html, /(?:http-equiv="refresh"[^>]*billing|NEXT_REDIRECT[^<]*billing|billing\?reason=expired)/i, "streamed redirect to billing");
    }
  } finally { await client.close(); }
});
