import { createHash } from "node:crypto";
export async function firebaseRateLimit(db, key, max, windowMs=900000, now=Date.now()) {
  const bucket=Math.floor(now/windowMs);
  const id=createHash("sha256").update(JSON.stringify([key,bucket])).digest("hex");
  const row=await db.collection("auth_rate_limits").findOneAndUpdate({_id:id},
    {$inc:{count:1},$setOnInsert:{expiresAt:new Date((bucket+2)*windowMs)}},
    {upsert:true,returnDocument:"after"});
  return row.count<=max;
}
