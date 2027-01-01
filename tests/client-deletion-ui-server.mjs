// Disposable local fixtures for manual UI QA. Never uses a production database.
import { MongoMemoryServer } from "mongodb-memory-server-core";
import { MongoClient } from "mongodb";
import { spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { hashPasswordArgon2id } from "../lib/security/password.js";

const mongo = await MongoMemoryServer.create({ instance: { ip: "127.0.0.1" } });
const connection = await MongoClient.connect(mongo.getUri());
const db = connection.db("postfly"), base = "http://127.0.0.1:3223";
await db.collection("users").insertMany([
  { userId: "ui-admin", name: "Local QA Admin", email: "admin@example.test", passwordHash: await hashPasswordArgon2id("739251"), role: "admin", status: "Active", emailVerified: true },
  { userId: "ui-client", name: "Disposable QA Client", email: "client@example.test", role: "user", status: "Active", organizationId: "ui-workspace" }
]);
await db.collection("organizations").insertOne({ organizationId: "ui-workspace", ownerUserId: "ui-client", name: "Disposable workspace", status: "Active" });
await db.collection("organization_memberships").insertOne({ organizationId: "ui-workspace", userId: "ui-client", role: "org_owner", status: "Active" });
const server = spawn(process.execPath, ["node_modules/next/dist/bin/next", "start", "--hostname", "127.0.0.1", "--port", "3223"], {
  stdio: "inherit", env: { ...process.env, NODE_ENV: "production", DATABASE_URL: mongo.getUri("postfly"),
    NEXT_PUBLIC_APP_URL: base, NEXT_PUBLIC_BASE_URL: base, FIREBASE_PROJECT_ID: "", FIREBASE_WEB_API_KEY: "",
    SMTP_USER: "", SMTP_PASS: "", RESEND_API_KEY: "", EMAIL_USER: "", EMAIL_PASS: "",
    SESSION_SIGNING_SECRET: randomBytes(32).toString("hex"), ENCRYPTION_MASTER_KEY: randomBytes(32).toString("hex") }
});
console.log("Local-only admin UI fixtures available at " + base);
await new Promise(resolve => { server.once("exit", resolve); process.once("SIGINT", resolve); process.once("SIGTERM", resolve); setTimeout(resolve, 900000).unref(); });
server.kill();
await connection.close();
await mongo.stop();
