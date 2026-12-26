import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { MongoClient } from "mongodb";
import { createStore, key } from "../../lib/social/store.mjs";
import { leadEvent, processLeadAutomation } from "../../lib/leadAutomation.mjs";
import { acquireAISlot } from "../../lib/ai/concurrency.mjs";

test("workspace AI slots enforce concurrency and recover expired leases", {skip:!process.env.SOCIAL_TEST_MONGODB}, async () => {
  const client = new MongoClient(process.env.SOCIAL_TEST_MONGODB);
  const db = client.db("postfly_test_slots_" + randomUUID().replaceAll("-", ""));
  try {
    await client.connect();
    const releases = await Promise.all(Array.from({length: 3}, () => acquireAISlot(db, "a")));
    await assert.rejects(acquireAISlot(db, "a"), /concurrency/);
    const other = await acquireAISlot(db, "b");
    await releases[0]();
    const replacement = await acquireAISlot(db, "a");
    await db.collection("workspace_ai_slots").updateMany({organizationId:"a"}, {$set:{expiresAt:new Date(0)}});
    const recovered = await acquireAISlot(db, "a");
    await Promise.all([...releases, other, replacement, recovered].map(release => release()));
  } finally {
    await db.dropDatabase();
    await client.close();
  }
});
import { claimDuePost,settleDispatch } from "../../lib/scheduledPublishing.mjs";

test("MongoDB workers claim a scheduled post once and reject stale settlements",{skip:!process.env.SOCIAL_TEST_MONGODB},async()=>{
  const client=new MongoClient(process.env.SOCIAL_TEST_MONGODB);
  const db=client.db("postfly_test_schedule_"+randomUUID().replaceAll("-",""));
  try {
    await client.connect();
    const posts=db.collection("posts"), now=new Date();
    await posts.insertMany([
      {_id:"due",organizationId:"a",status:"Scheduled",scheduledDispatchAt:now},
      {_id:"later",organizationId:"b",status:"Scheduled",scheduledDispatchAt:new Date(+now+3600000)},
      {_id:"draft",organizationId:"a",status:"Draft",scheduledDispatchAt:now}
    ]);
    const claims=(await Promise.all(Array.from({length:12},()=>claimDuePost(posts,now)))).filter(Boolean);
    assert.equal(claims.length,1);
    const [post]=claims;
    assert.equal(post._id,"due");
    for(const bad of [{organizationId:"b"},{dispatchToken:"stale"}])
      assert.equal((await settleDispatch(posts,{...post,...bad},"Failed","stale")).modifiedCount,0);
    assert.equal((await settleDispatch(posts,post,"Failed","provider rejected")).modifiedCount,1);
    assert.equal((await settleDispatch(posts,post,"Published",null)).modifiedCount,0);
    assert.equal(await claimDuePost(posts,now),null);
    assert.equal((await posts.findOne({_id:"due"})).dispatchError,"provider rejected");
    assert.equal((await posts.findOne({_id:"later"})).status,"Scheduled");
  }finally{if(client.topology)await db.dropDatabase();await client.close();}
});

test("social compound keys isolate tenants",()=>{
  assert.notEqual(key("tenant-a","post"),key("tenant-b","post"));
  assert.equal(key("tenant-a","post"),key("tenant-a","post"));
});
test("MongoDB social jobs and one-time OAuth cache", {skip:!process.env.SOCIAL_TEST_MONGODB},async()=>{
  const client=new MongoClient(process.env.SOCIAL_TEST_MONGODB);
  const db=client.db("postfly_test_social_"+randomUUID().replaceAll("-",""));
  try {
    await client.connect();
    const store=createStore(async()=>db);
    await store.enqueue("a","sync",{account:"1"},"same");
    await store.enqueue("a","sync",{account:"1"},"same");
    await store.enqueue("b","sync",{account:"1"},"same");
    assert.equal(await db.collection("social_jobs").countDocuments(),2);
    const cache=await store.cache();
    assert.equal(await cache.set("state","value",{NX:true,EX:30}),"OK");
    assert.equal(await cache.set("state","other",{NX:true,EX:30}),null);
    assert.equal(await cache.getDel("state"),"value");
    assert.equal(await cache.getDel("state"),null);
  } finally {
    if (client.topology) await db.dropDatabase();
    await client.close();
  }
});
test("MongoDB lead automation respects workspace scope and processes events once", {skip:!process.env.SOCIAL_TEST_MONGODB},async()=>{
  const client=new MongoClient(process.env.SOCIAL_TEST_MONGODB);
  const db=client.db("postfly_test_automation_"+randomUUID().replaceAll("-",""));
  try {
    await client.connect();
    const now=new Date(Date.now()-1000);
    await db.collection("users").insertOne({userId:"u",role:"org_owner",status:"Active",organizationId:"a",createdAt:now});
    await db.collection("organizations").insertOne({organizationId:"a",status:"Active"});
    await db.collection("organization_memberships").insertOne({organizationId:"a",userId:"u",role:"org_owner",status:"Active"});
    await db.collection("lead_automation_rules").insertOne({organizationId:"a",ownerId:"u",enabled:true,trigger:"created",
      action:"follow_up",hours:24,createdAt:now,enabledAt:now});
    await db.collection("crm_leads").insertOne({organizationId:"a",id:"lead",pendingAutomation:[leadEvent("created","New","u")]});
    assert.equal(await processLeadAutomation(db),1);
    assert.equal(await processLeadAutomation(db),0);
    const lead=await db.collection("crm_leads").findOne({id:"lead"});
    assert.ok(lead.followUpAt instanceof Date);
    assert.equal(lead.activity.length,1);
    await db.collection("users").updateOne({userId:"u"},{$set:{trialStartDate:new Date(Date.now()-6*86400000)}});
    await db.collection("crm_leads").insertOne({organizationId:"a",id:"expired",pendingAutomation:[leadEvent("created","New","u")]});
    assert.equal(await processLeadAutomation(db),1);
    assert.equal((await db.collection("crm_leads").findOne({id:"expired"})).followUpAt,undefined);
  } finally {
    if (client.topology) await db.dropDatabase();
    await client.close();
  }
});
