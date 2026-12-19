import { randomUUID } from "node:crypto";
import { MongoClient } from "mongodb";
import { hashPasswordArgon2id, validatePasswordPolicy } from "../lib/security/password.js";
import { firebaseAuth, hasFirebaseAdminCredentials } from "../lib/firebaseIdentity.js";
import { ROLES, isPlatformAdminRole } from "../lib/security/rbac.js";

function parseArgs(argv) {
  const args = {};
  for (const item of argv) {
    if (item.startsWith("--")) {
      const idx = item.indexOf("=");
      if (idx > 2) args[item.slice(2, idx)] = item.slice(idx + 1);
      else args[item.slice(2)] = "true";
    }
  }
  return args;
}

const args = parseArgs(process.argv.slice(2));
const email = String(args.email || "").toLowerCase().trim();
const password = String(args.password || "");
const name = String(args.name || "Postflyr Super Admin").trim();
const role = String(args.role || ROLES.SUPER_ADMIN).toLowerCase().trim();

if (!email || !password) {
  console.error("Usage: node --env-file=.env.local scripts/create-admin.mjs --email=<email> --password=<strong-password> [--name=Admin] [--role=super_admin]");
  process.exit(1);
}

if (!isPlatformAdminRole(role)) {
  console.error("Role must be a platform admin role: super_admin, platform_security_admin, support_admin, or billing_admin.");
  process.exit(1);
}

const policy = validatePasswordPolicy(password, { email, requireStrong: true });
if (!policy.valid) {
  console.error("Weak password:", policy.errors.join(" "));
  process.exit(1);
}

const mc = await MongoClient.connect(process.env.DATABASE_URL || "mongodb://127.0.0.1:27017/postflyr");
const db = mc.db("postfly");

let firebaseUid = null;
if (hasFirebaseAdminCredentials()) {
  const fb = firebaseAuth();
  const existingFb = await fb.getUserByEmail(email).catch(() => null);
  if (existingFb) {
    const updatedFb = await fb.updateUser(existingFb.uid, {
      password,
      displayName: name,
      emailVerified: true,
      disabled: false
    });
    firebaseUid = updatedFb.uid;
  } else {
    const createdFb = await fb.createUser({
      email,
      password,
      displayName: name,
      emailVerified: true
    });
    firebaseUid = createdFb.uid;
  }
}

const passwordHash = await hashPasswordArgon2id(password);
const now = new Date().toISOString();
const existing = await db.collection("users").findOne({ email });

if (existing) {
  await db.collection("users").updateOne(
    { email },
    {
      $set: {
        name: existing.name || name,
        role,
        passwordHash,
        passwordAlgo: "argon2id",
        emailVerified: true,
        status: "active",
        ...(firebaseUid ? { firebaseUid } : {}),
        updatedAt: now
      }
    }
  );
  console.log(`PROMOTED_ADMIN: ${email} role=${role} userId=${existing.userId}${firebaseUid ? ` firebaseUid=${firebaseUid}` : ""}`);
} else {
  const userId = `usr_${randomUUID().replace(/-/g, "").slice(0, 16)}`;
  const organizationId = `org_${randomUUID().replace(/-/g, "").slice(0, 16)}`;
  await db.collection("organizations").insertOne({
    organizationId,
    name: `${name} Organization`,
    ownerUserId: userId,
    plan: "Pro Unlimited",
    isPaid: true,
    status: "active",
    createdAt: now,
    updatedAt: now
  });
  await db.collection("users").insertOne({
    userId,
    organizationId,
    name,
    email,
    role,
    passwordHash,
    passwordAlgo: "argon2id",
    emailVerified: true,
    status: "active",
    mfaEnabled: false,
    plan: "Pro Unlimited",
    isPaid: true,
    ...(firebaseUid ? { firebaseUid } : {}),
    createdAt: now,
    updatedAt: now
  });
  console.log(`CREATED_ADMIN: ${email} role=${role} userId=${userId}${firebaseUid ? ` firebaseUid=${firebaseUid}` : ""}`);
}

await mc.close();
