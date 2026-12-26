import { MongoClient } from "mongodb";
import { rotationChanges } from "../lib/security/rotation.mjs";
import { encryptSecret, decryptSecret, getEncryptionKeyStatus } from "../lib/security/crypto.js";

const args = process.argv.slice(2);
const database = args.find(a => a.startsWith("--database="))?.slice(11);
const apply = args.includes("--apply");
if (!process.env.DATABASE_URL || !process.env.ENCRYPTION_MASTER_KEY ||
    !process.env.ENCRYPTION_KEY_ID || !database ||
    (apply && !args.includes("--confirm-database=" + database))) {
  console.error("Set DATABASE_URL, ENCRYPTION_MASTER_KEY and ENCRYPTION_KEY_ID. Supply --database=NAME. Writes also require --apply --confirm-database=NAME.");
  process.exit(1);
}
// Fail before connecting if the key ring is invalid.
try { if (decryptSecret(encryptSecret("rotation-check")) !== "rotation-check") throw new Error(); }
catch { console.error("Encryption configuration is invalid."); process.exit(1); }

const client = new MongoClient(process.env.DATABASE_URL);
const totals = { scanned: 0, fields: 0, updated: 0, conflicts: 0, errors: 0 };
try {
  await client.connect();
  const db = client.db(database);
  const collections = await db.listCollections({}, { nameOnly: false }).toArray();
  for (const info of collections) {
    // Temporary OAuth selection envelopes expire naturally; retain the old key
    // until their TTL has elapsed and pending jobs have drained.
    if (info.type !== "collection" || info.name.startsWith("system.") || info.name === "social_cache") continue;
    const collection = db.collection(info.name);
    for await (const document of collection.find({}, { batchSize: 100 })) {
      totals.scanned++;
      try {
        const changes = rotationChanges(document, info.name);
        totals.fields += changes.length;
        if (!apply || !changes.length) continue;
        const filter = { _id: document._id };
        const set = {};
        for (const change of changes) {
          filter[change.path] = { $eq: change.before };
          set[change.path] = change.after;
        }
        const result = await collection.updateOne(filter, { $set: set });
        if (result.matchedCount) totals.updated++;
        else totals.conflicts++;
      } catch { totals.errors++; }
    }
  }
  console.log(JSON.stringify({ mode: apply ? "apply" : "dry-run", activeKeyId: getEncryptionKeyStatus().activeKeyId, ...totals }));
  if (totals.errors || totals.conflicts) process.exitCode = 1;
} catch {
  console.error("Rotation scan failed. Check database access and rerun in dry-run mode.");
  process.exitCode = 1;
} finally { await client.close(); }
