import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { MongoMemoryServer } from "mongodb-memory-server-core";
import { MongoClient } from "mongodb";
import { encryptSecret, decryptSecret } from "../lib/security/crypto.js";
import { seal, open } from "../lib/social/meta.mjs";

const mongo = await MongoMemoryServer.create({ instance: { ip: "127.0.0.1" } });
const client = new MongoClient(mongo.getUri("postfly"));
const env = { ...process.env, DATABASE_URL: mongo.getUri("postfly"),
  ENCRYPTION_KEY_ID: "new", ENCRYPTION_MASTER_KEY: "test-new-key",
  ENCRYPTION_LEGACY_KEYS: "old:test-old-key" };
function run(args) {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, ["scripts/rotate-encryption.mjs", ...args], { env, stdio: ["ignore", "pipe", "pipe"] });
    let out = "";
    child.stdout.on("data", data => { out += data; });
    child.stderr.resume();
    child.on("error", reject);
    child.on("close", code => resolve({ code, out }));
  });
}
const names = ["ENCRYPTION_KEY_ID", "ENCRYPTION_MASTER_KEY", "ENCRYPTION_LEGACY_KEYS"];
const original = Object.fromEntries(names.map(k => [k, process.env[k]]));
try {
  Object.assign(process.env, { ENCRYPTION_KEY_ID: "old", ENCRYPTION_MASTER_KEY: "test-old-key", ENCRYPTION_LEGACY_KEYS: "" });
  const db = client.db("postfly");
  await db.collection("settings").insertOne({ _id: "settings", nested: { key: encryptSecret("private") } });
  await db.collection("social_accounts").insertOne({ _id: "account", token: seal({ access: "private" }) });
  Object.assign(process.env, { ENCRYPTION_KEY_ID: "new", ENCRYPTION_MASTER_KEY: "test-new-key", ENCRYPTION_LEGACY_KEYS: "old:test-old-key" });
  const dry = await run(["--database=postfly"]);
  assert.equal(dry.code, 0);
  assert.equal(JSON.parse(dry.out).fields, 2);
  assert.match((await db.collection("settings").findOne({ _id: "settings" })).nested.key, /^enc:old:/);
  assert.equal((await run(["--database=postfly", "--apply"])).code, 1);
  const applied = await run(["--database=postfly", "--apply", "--confirm-database=postfly"]);
  assert.equal(applied.code, 0);
  assert.equal(JSON.parse(applied.out).updated, 2);
  const key = (await db.collection("settings").findOne({ _id: "settings" })).nested.key;
  assert.match(key, /^enc:new:/);
  assert.equal(decryptSecret(key), "private");
  assert.deepEqual(open((await db.collection("social_accounts").findOne({ _id: "account" })).token), { access: "private" });
  const repeat = await run(["--database=postfly"]);
  assert.equal(JSON.parse(repeat.out).fields, 0);
  console.log("Isolated rotation dry-run, confirmation, apply and repeat passed.");
} finally {
  for (const k of names) {
    if (original[k] === undefined) delete process.env[k]; else process.env[k] = original[k];
  }
  await client.close();
  await mongo.stop();
}
