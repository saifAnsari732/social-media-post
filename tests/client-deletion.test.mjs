import test from "node:test";
import assert from "node:assert/strict";
import { MongoMemoryServer } from "mongodb-memory-server-core";
import { MongoClient } from "mongodb";
import { clientDeletionPreview, deleteClient } from "../lib/security/clientDeletion.mjs";

test("client cleanup isolates workspaces, protects admins, retries failures and deduplicates requests", async () => {
  const server = await MongoMemoryServer.create({instance:{ip:"127.0.0.1"}});
  const client = await MongoClient.connect(server.getUri());
  try {
    const db = client.db("postfly");
    await db.collection("users").insertMany([{userId:"admin",role:"admin"},{userId:"client",role:"org_owner",firebaseUid:"firebase-client"},{userId:"other",role:"user"}]);
    await db.collection("organizations").insertMany([{organizationId:"owned",ownerUserId:"client"},{organizationId:"unrelated",ownerUserId:"other"}]);
    await db.collection("organization_memberships").insertMany([{userId:"client",organizationId:"owned",status:"Active"},{userId:"other",organizationId:"unrelated",status:"Active"}]);
    await db.collection("posts").insertMany([{userId:"client",text:"legacy"},{userId:"client",organizationId:"unrelated",text:"keep"}]);
    await db.collection("sessions").insertOne({userId:"client"});
    const options = {db,userId:"client",actorId:"admin",confirmation:"DELETE client",
      deleteFirebaseUser: async () => {throw Error("Firebase unavailable");},
      deleteOrganization: async id => {
        assert.equal(id,"owned");
        await db.collection("organization_memberships").deleteMany({organizationId:id});
        await db.collection("organizations").deleteOne({organizationId:id});
      }};
    await assert.rejects(clientDeletionPreview(db,"admin","other"), {status:403});
    await assert.rejects(clientDeletionPreview(db,"client","client"), {status:403});
    await assert.rejects(deleteClient({...options,confirmation:"wrong"}), {status:400});
    await db.collection("organization_memberships").insertOne({userId:"other",organizationId:"owned",status:"Active"});
    await assert.rejects(clientDeletionPreview(db,"client","admin"), {status:409});
    await db.collection("organization_memberships").deleteOne({userId:"other",organizationId:"owned"});
    await assert.rejects(deleteClient(options),{status:503});
    assert.equal((await db.collection("users").findOne({userId:"client"})).status,"Blocked");
    assert.equal(await db.collection("sessions").countDocuments({userId:"client"}),0);
    assert.ok(await db.collection("organizations").findOne({organizationId:"owned"}));
    let release; const wait = new Promise(resolve => release=resolve);
    let started; const ready = new Promise(resolve => started=resolve);
    const pending=deleteClient({...options,deleteFirebaseUser:async uid=>{assert.equal(uid,"firebase-client");started();await wait;}});
    await ready;
    await assert.rejects(deleteClient(options),{status:409});
    release(); assert.equal((await pending).deleted,true);
    assert.equal(await db.collection("users").findOne({userId:"client"}),null);
    assert.equal(await db.collection("posts").countDocuments({userId:"client",organizationId:{$exists:false}}),0);
    assert.ok(await db.collection("posts").findOne({organizationId:"unrelated"}));
    assert.ok(await db.collection("users").findOne({userId:"other"}));
    assert.equal((await deleteClient(options)).alreadyCompleted,true);
    assert.equal((await db.collection("client_deletions").findOne({_id:"client"})).status,"completed");
  } finally { await client.close(); await server.stop(); }
});
