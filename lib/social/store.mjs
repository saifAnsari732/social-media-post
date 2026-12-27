import { createHash } from "node:crypto";
import clientPromise from "../mongodb.js";
import { random } from "./meta.mjs";

const names=new Set(["social_accounts","social_posts","social_comments","social_conversations",
  "social_messages","social_notifications","social_jobs","social_audit","social_cache"]);
export const key=(...parts)=>createHash("sha256").update(JSON.stringify(parts)).digest("hex");
export function createStore(getDb) {
  const collection=async name=>{
    if (!names.has(name)) throw new Error("Invalid social collection");
    return (await getDb()).collection(name);
  };
  async function account(tenant,platform,id) {
    const row=await (await collection("social_accounts")).findOne({tenant,platform,id,status:"connected"});
    if (!row) throw new Error("Account unavailable");
    return row;
  }
  async function enqueue(tenant,kind,payload,id=random()) {
    const jobs=await collection("social_jobs");
    const now=new Date();
    await jobs.updateOne({_id:key(tenant,id)},{$setOnInsert:{id,tenant,kind,payload,status:"pending",attempts:0,
      available_at:now,created_at:now,updated_at:now}},{upsert:true});
  }
  async function audit(tenant,actor,action,details={}) {
    await (await collection("social_audit")).insertOne({tenant,actor,action,details,created_at:new Date()});
  }
  async function cache() {
    const c=await collection("social_cache");
    const expiry=seconds=>new Date(Date.now()+seconds*1000);
    return {
      async set(id,value,opts={}) {
        const expiresAt=expiry(opts.EX || 600);
        if (opts.NX) {
          try { await c.insertOne({_id:id,value,expiresAt}); return "OK"; }
          catch(e) {
            if (e.code!==11000) throw e;
            const r=await c.updateOne({_id:id,expiresAt:{$lte:new Date()}},{$set:{value,expiresAt}});
            return r.modifiedCount ? "OK" : null;
          }
        }
        await c.updateOne({_id:id},{$set:{value,expiresAt}},{upsert:true}); return "OK";
      },
      async get(id) { return (await c.findOne({_id:id,expiresAt:{$gt:new Date()}}))?.value ?? null; },
      async getDel(id) { return (await c.findOneAndDelete({_id:id,expiresAt:{$gt:new Date()}}))?.value ?? null; },
      async incr(id) {
        const now = new Date();
        const nextExpiry = expiry(120);
        try {
          const row = await c.findOneAndUpdate(
            { _id: id, expiresAt: { $gt: now } },
            { $inc: { value: 1 } },
            { returnDocument: "after" }
          );
          if (row) return row.value;
          const reset = await c.findOneAndUpdate(
            { _id: id },
            { $set: { value: 1, expiresAt: nextExpiry } },
            { upsert: true, returnDocument: "after" }
          );
          return reset.value;
        } catch (e) {
          if (e.code !== 11000) throw e;
          const retry = await c.findOneAndUpdate({ _id: id }, { $inc: { value: 1 } }, { returnDocument: "after" });
          return retry?.value ?? 1;
        }
      },
      async expire(id,seconds) { await c.updateOne({_id:id},{$set:{expiresAt:expiry(seconds)}}); }
    };
  }
  return {collection,account,enqueue,audit,cache};
}
const store=createStore(async()=>{
  if (!process.env.DATABASE_URL) throw new Error("MongoDB is required for social storage");
  return (await clientPromise).db("postfly");
});
export const {collection,account,enqueue,audit}=store;
export const socialCache=store.cache;
