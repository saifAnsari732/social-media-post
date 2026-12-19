import test from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import net from "node:net";
import {
  encryptSecret,
  decryptSecret,
  redactSecrets,
  assertSafeExternalUrl
} from "../lib/security/crypto.js";
import {
  validatePasswordPolicy,
  hashPasswordArgon2id,
  verifyPassword
} from "../lib/security/password.js";
import {
  generateTotpSecret,
  generateTotpCode,
  verifyTotpCode,
  verifyBackupCode
} from "../lib/security/totp.js";
import {
  assertCanAssignRole,
  ROLES,
  PERMISSIONS,
  ROLE_PERMISSIONS
} from "../lib/security/rbac.js";
import {
  issueEmailVerificationToken,
  consumeEmailVerificationToken
} from "../lib/security/emailVerification.js";
import {
  isSmtpConfigured,
  sendPasswordResetEmail,
  sendEmailVerificationEmail
} from "../lib/email.js";

const BASE_URL = process.env.TEST_BASE_URL || "http://127.0.0.1:3001";
// These tests create users and modify sessions. Run only against an isolated
// test server with explicit opt-in.
const liveTest = process.env.RUN_LIVE_SECURITY_TESTS === "1" ? test : test.skip;
const randomTestIp = () =>
  `198.51.${Math.floor(Math.random() * 250) + 1}.${Math.floor(Math.random() * 250) + 1}`;

function extractCookies(res) {
  const raw = res.headers.getSetCookie ? res.headers.getSetCookie() : [];
  const map = {};
  for (const line of raw) {
    const first = line.split(";")[0];
    const idx = first.indexOf("=");
    if (idx > 0) {
      map[first.slice(0, idx).trim()] = first.slice(idx + 1).trim();
    }
  }
  return { raw, map };
}

function cookieHeader(cookieMap) {
  return Object.entries(cookieMap)
    .filter(([, v]) => v !== "")
    .map(([k, v]) => `${k}=${v}`)
    .join("; ");
}

// ── UNIT TESTS: MODULE 1 & 3 CRYPTOGRAPHY, PASSWORD, TOTP, RBAC ──────────────

test("AES-256-GCM encryption at rest, tamper detection & key rotation", () => {
  process.env.ENCRYPTION_KEY_ID = "v1";
  process.env.ENCRYPTION_MASTER_KEY = "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef";
  process.env.ENCRYPTION_LEGACY_KEYS = "";

  const token = "EAA_super_secret_oauth_token_1234567890";
  const ct1 = encryptSecret(token);
  const ct2 = encryptSecret(token);

  assert.ok(ct1.startsWith("enc:v1:"));
  assert.notEqual(ct1, ct2, "Random IV must produce unique ciphertexts");
  assert.equal(decryptSecret(ct1), token);

  // Tamper check
  const tampered = ct1.slice(0, -4) + "AAAA";
  assert.throws(() => decryptSecret(tampered));

  // Key rotation: switch active key to v2 while keeping v1 in ENCRYPTION_LEGACY_KEYS
  process.env.ENCRYPTION_LEGACY_KEYS = `v1:${process.env.ENCRYPTION_MASTER_KEY}`;
  process.env.ENCRYPTION_KEY_ID = "v2";
  process.env.ENCRYPTION_MASTER_KEY = "fedcba9876543210fedcba9876543210fedcba9876543210fedcba9876543210";

  assert.equal(decryptSecret(ct1), token, "Must decrypt v1 ciphertext after rotating active key to v2");
  const ctV2 = encryptSecret(token);
  assert.ok(ctV2.startsWith("enc:v2:"));
  assert.equal(decryptSecret(ctV2), token);
});

test("Secret redaction & SSRF URL guard", () => {
  const redacted = redactSecrets({
    accessToken: "EAA1234567890",
    passwordHash: "secret",
    nested: { refreshToken: "ya29.secret_refresh" },
    safeField: "ok"
  });
  assert.equal(redacted.accessToken, "[REDACTED]");
  assert.equal(redacted.passwordHash, "[REDACTED]");
  assert.equal(redacted.nested.refreshToken, "[REDACTED]");
  assert.equal(redacted.safeField, "ok");

  assert.throws(() => assertSafeExternalUrl("http://127.0.0.1:8080/admin"));
  assert.throws(() => assertSafeExternalUrl("http://169.254.169.254/latest/meta-data/"));
  assert.throws(() => assertSafeExternalUrl("http://10.0.0.5/internal"));
  assert.throws(() => assertSafeExternalUrl("file:///etc/passwd"));
  assert.equal(assertSafeExternalUrl("https://graph.facebook.com/v20.0/me"), "https://graph.facebook.com/v20.0/me");
});

test("Argon2id password policy, hashing & legacy SHA-256 rehash detection", async () => {
  assert.equal(validatePasswordPolicy("short").valid, false);
  assert.equal(validatePasswordPolicy("739251").valid, true);
  assert.equal(validatePasswordPolicy("password123").valid, true);
  assert.equal(validatePasswordPolicy("x".repeat(129)).valid, false);
  assert.equal(validatePasswordPolicy("alllowercase1!", { requireStrong: true }).valid, false);
  assert.equal(validatePasswordPolicy("password123", { requireStrong: true }).valid, false);
  assert.equal(validatePasswordPolicy("ValidPass!2026", { requireStrong: true }).valid, true);
  assert.equal(validatePasswordPolicy("ValidPass!2026", { email: "alice@example.com" }).valid, true);

  const hash = await hashPasswordArgon2id("ValidPass!2026");
  assert.ok(hash.startsWith("$argon2id$"));

  const ok = await verifyPassword("ValidPass!2026", hash);
  assert.equal(ok.valid, true);
  assert.equal(ok.needsRehash, false);

  const wrong = await verifyPassword("WrongPass!2026", hash);
  assert.equal(wrong.valid, false);

  // Legacy SHA-256 hash should verify & request Argon2id rehash
  const legacySha = crypto.createHash("sha256").update("LegacyPass123").digest("hex");
  const legacyCheck = await verifyPassword("LegacyPass123", legacySha);
  assert.equal(legacyCheck.valid, true);
  assert.equal(legacyCheck.needsRehash, true);
});

test("RFC 6238 TOTP MFA & single-use recovery backup codes", () => {
  const setup = generateTotpSecret("sec@postflyr.io", "Postflyr");
  assert.ok(setup.otpauthUri.startsWith("otpauth://totp/"));
  assert.ok(setup.encryptedSecret.startsWith("enc:"));
  assert.equal(setup.backupCodes.length, 8);

  const code = generateTotpCode(setup.secretBase32);
  assert.equal(code.length, 6);
  assert.equal(verifyTotpCode(setup.encryptedSecret, code), true);
  assert.equal(verifyTotpCode(setup.encryptedSecret, "000000"), false);

  const firstUse = verifyBackupCode(setup.backupCodes[0], setup.backupCodeHashes);
  assert.equal(firstUse.valid, true);
  assert.equal(firstUse.remainingHashes.length, 7);

  // Replay of same backup code must fail
  const replay = verifyBackupCode(setup.backupCodes[0], firstUse.remainingHashes);
  assert.equal(replay.valid, false);
});

test("RBAC role matrix & privilege escalation prevention", () => {
  assert.equal(ROLE_PERMISSIONS[ROLES.VIEWER].includes(PERMISSIONS.PUBLISH), false);
  assert.equal(ROLE_PERMISSIONS[ROLES.VIEWER].includes(PERMISSIONS.READ), true);
  assert.equal(ROLE_PERMISSIONS[ROLES.SUPER_ADMIN].includes(PERMISSIONS.MANAGE_SECURITY), true);

  // Self-elevation blocked
  assert.throws(() =>
    assertCanAssignRole({ userId: "u1", role: ROLES.ORG_ADMIN }, "u1", ROLES.ORG_OWNER)
  );
  // Non-super-admin cannot assign platform admin roles
  assert.throws(() =>
    assertCanAssignRole({ userId: "u1", role: ROLES.ORG_OWNER }, "u2", ROLES.SUPER_ADMIN)
  );
  // Org Owner can assign Editor
  assert.equal(
    assertCanAssignRole({ userId: "u1", role: ROLES.ORG_OWNER }, "u2", ROLES.EDITOR),
    true
  );
});

// ── LIVE HTTP INTEGRATION TESTS (AGAINST RUNNING SERVER ON PORT 3001) ────────

liveTest("Live API security headers, spoofed x-user-id rejection, refresh token rotation & reuse detection", async () => {
  // 1. Spoofing x-user-id without verified HttpOnly session cookie MUST return 401
  const spoofRes = await fetch(`${BASE_URL}/api/accounts`, {
    headers: { "x-user-id": "eb994f0c8e6f7fb4c2629561" }
  });
  assert.equal(spoofRes.status, 401, "Spoofed x-user-id must be rejected with 401");
  assert.equal(spoofRes.headers.get("x-content-type-options"), "nosniff");
  assert.equal(spoofRes.headers.get("x-frame-options"), "DENY");
  assert.equal(spoofRes.headers.get("x-api-version"), "1.0");

  // 2. Weak password rejected at signup
  const ip6 = randomTestIp();
  const weakRes = await fetch(`${BASE_URL}/api/auth/signup`, {
    method: "POST",
    headers: { "Content-Type": "application/json", "x-forwarded-for": ip6 },
    body: JSON.stringify({ name: "Weak User", email: `weak_${Date.now()}@test.local`, password: "123" })
  });
  assert.equal(weakRes.status, 400);

  // 3. Strong signup issues HttpOnly session, access token, and rotating refresh token cookies
  const emailA = `tenant_a_${Date.now()}@test.local`;
  const signupA = await fetch(`${BASE_URL}/api/auth/signup`, {
    method: "POST",
    headers: { "Content-Type": "application/json", "x-forwarded-for": ip6 },
    body: JSON.stringify({ name: "Tenant Alpha", email: emailA, password: "StrongPass!2026" })
  });
  assert.equal(signupA.status, 201);
  const cookiesA = extractCookies(signupA);
  assert.ok(cookiesA.map.postfly_session, "postfly_session cookie must be set");
  assert.ok(cookiesA.map.postfly_access_token, "postfly_access_token cookie must be set");
  assert.ok(cookiesA.map.postfly_refresh_token, "postfly_refresh_token cookie must be set");
  assert.ok(cookiesA.raw.some((c) => c.startsWith("postfly_session=") && /HttpOnly/i.test(c)));
  assert.ok(cookiesA.raw.some((c) => c.startsWith("postfly_refresh_token=") && /HttpOnly/i.test(c)));

  // 4. Refresh token rotation succeeds and issues a NEW refresh token
  const oldRefreshToken = cookiesA.map.postfly_refresh_token;
  const refresh1 = await fetch(`${BASE_URL}/api/auth/refresh`, {
    method: "POST",
    headers: { Cookie: cookieHeader(cookiesA.map) }
  });
  assert.equal(refresh1.status, 200);
  const rotatedCookies = extractCookies(refresh1);
  assert.ok(rotatedCookies.map.postfly_refresh_token);
  assert.notEqual(rotatedCookies.map.postfly_refresh_token, oldRefreshToken, "Refresh token must rotate");

  // 5. Replaying the OLD refresh token triggers Reuse Detection (401) & revokes parent session!
  const replayRes = await fetch(`${BASE_URL}/api/auth/refresh`, {
    method: "POST",
    headers: { Cookie: `postfly_refresh_token=${oldRefreshToken}` }
  });
  assert.equal(replayRes.status, 401);
  const replayJson = await replayRes.json();
  assert.equal(replayJson.reuseDetected, true);

  // Parent session must now be revoked!
  const afterReuseMe = await fetch(`${BASE_URL}/api/auth/me`, {
    headers: { Cookie: cookieHeader(cookiesA.map) }
  });
  assert.equal(afterReuseMe.status, 401, "Parent session must be revoked after refresh token reuse");
});

liveTest("Live Multi-Tenant IDOR isolation, single-use password reset, brute-force lockout & Super Admin controls", async () => {
  const ts = Date.now();
  const emailA = `iso_a_${ts}@test.local`;
  const emailB = `iso_b_${ts}@test.local`;

  const ip7 = randomTestIp();
  const sA = await fetch(`${BASE_URL}/api/auth/signup`, {
    method: "POST",
    headers: { "Content-Type": "application/json", "x-forwarded-for": ip7 },
    body: JSON.stringify({ name: "Company A", email: emailA, password: "CompanyA!2026" })
  });
  assert.equal(sA.status, 201);
  const cA = extractCookies(sA).map;

  const sB = await fetch(`${BASE_URL}/api/auth/signup`, {
    method: "POST",
    headers: { "Content-Type": "application/json", "x-forwarded-for": ip7 },
    body: JSON.stringify({ name: "Company B", email: emailB, password: "CompanyB!2026" })
  });
  assert.equal(sB.status, 201);
  const cB = extractCookies(sB).map;

  // Company A creates an automation rule
  const createRuleRes = await fetch(`${BASE_URL}/api/rules`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Cookie: cookieHeader(cA) },
    body: JSON.stringify({ name: "Secret Rule A", platform: "instagram", triggerType: "comment", keywords: ["price"] })
  });
  assert.equal(createRuleRes.status, 201);
  const ruleA = (await createRuleRes.json()).rule;
  const ruleId = String(ruleA._id);

  // Company B attempts IDOR read & delete on Company A's rule -> MUST BE 403!
  const idorGet = await fetch(`${BASE_URL}/api/rules/${ruleId}`, {
    headers: { Cookie: cookieHeader(cB) }
  });
  assert.equal(idorGet.status, 403, "Cross-tenant IDOR GET must return 403");

  const idorDel = await fetch(`${BASE_URL}/api/rules/${ruleId}`, {
    method: "DELETE",
    headers: { Cookie: cookieHeader(cB) }
  });
  assert.equal(idorDel.status, 403, "Cross-tenant IDOR DELETE must return 403");

  // Self-service tenant export works & never leaks secrets
  const expRes = await fetch(`${BASE_URL}/api/tenant/export`, {
    headers: { Cookie: cookieHeader(cA) }
  });
  assert.equal(expRes.status, 200);
  const expJson = await expRes.json();
  assert.equal(expJson.success, true);
  assert.equal(JSON.stringify(expJson).includes("passwordHash"), false);

  // Regular tenant cannot access Super Admin endpoints -> 403
  const saDeny = await fetch(`${BASE_URL}/api/super-admin/overview`, {
    headers: { Cookie: cookieHeader(cA) }
  });
  assert.equal(saDeny.status, 403);

  // Password reset without token MUST be rejected (400)
  const unauthReset = await fetch(`${BASE_URL}/api/auth/reset-password`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ action: "reset_password", email: emailB, newPassword: "HackedPass!2026" })
  });
  assert.equal(unauthReset.status, 400);

  // Brute-force lockout after 5 failed logins
  const bfEmail = `bf_${ts}@test.local`;
  await fetch(`${BASE_URL}/api/auth/signup`, {
    method: "POST",
    headers: { "Content-Type": "application/json", "x-forwarded-for": ip7 },
    body: JSON.stringify({ name: "BF User", email: bfEmail, password: "BrutePass!2026" })
  });
  for (let i = 0; i < 5; i++) {
    const failRes = await fetch(`${BASE_URL}/api/auth/login`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-forwarded-for": `198.51.100.${i + 10}` },
      body: JSON.stringify({ email: bfEmail, password: "WrongPassword!999" })
    });
    assert.equal(failRes.status, 401);
  }
  const lockedRes = await fetch(`${BASE_URL}/api/auth/login`, {
    method: "POST",
    headers: { "Content-Type": "application/json", "x-forwarded-for": "198.51.100.99" },
    body: JSON.stringify({ email: bfEmail, password: "BrutePass!2026" })
  });
  assert.equal(lockedRes.status, 429, "6th attempt must trigger brute-force lockout (429)");

  // OAuth callback with forged state is rejected
  const oauthForge = await fetch(`${BASE_URL}/api/auth/callback/facebook?code=fake&state=forged_state`, {
    redirect: "manual"
  });
  assert.equal(oauthForge.status, 307);
  assert.match(oauthForge.headers.get("location") || "", /OAuth%20security%20check%20failed/i);
});

liveTest("Live TOTP MFA enrollment/enforcement, active sessions, Super Admin 4-page APIs & /super-admin UI", async () => {
  // 1. Verify /super-admin route serves cleanly
  const uiRes = await fetch(`${BASE_URL}/super-admin`);
  assert.equal(uiRes.status, 200);

  // 2. Enroll TOTP MFA on a fresh user & verify MFA enforcement on next login
  const mfaEmail = `mfa_${Date.now()}@test.local`;
  const signupMfa = await fetch(`${BASE_URL}/api/auth/signup`, {
    method: "POST",
    headers: { "Content-Type": "application/json", "x-forwarded-for": `203.0.113.${Math.floor(Math.random() * 200) + 1}` },
    body: JSON.stringify({ name: "MFA User", email: mfaEmail, password: "MfaStrong!2026" })
  });
  assert.equal(signupMfa.status, 201);
  const cMfa = extractCookies(signupMfa).map;

  const setupRes = await fetch(`${BASE_URL}/api/auth/mfa`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Cookie: cookieHeader(cMfa) },
    body: JSON.stringify({ action: "setup" })
  });
  assert.equal(setupRes.status, 200);
  const setupJson = await setupRes.json();
  assert.ok(setupJson.manualSecret);

  const validCode = generateTotpCode(setupJson.manualSecret);
  const enableRes = await fetch(`${BASE_URL}/api/auth/mfa`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Cookie: cookieHeader(cMfa) },
    body: JSON.stringify({ action: "enable", code: validCode })
  });
  assert.equal(enableRes.status, 200);

  // Login without TOTP code -> session issued as mfaRequired=true, blocked on protected APIs until MFA verified!
  const loginNoMfa = await fetch(`${BASE_URL}/api/auth/login`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email: mfaEmail, password: "MfaStrong!2026" })
  });
  assert.equal(loginNoMfa.status, 200);
  const loginNoMfaJson = await loginNoMfa.json();
  assert.equal(loginNoMfaJson.mfaRequired, true);
  const pendingCookies = extractCookies(loginNoMfa).map;

  const blockedBeforeMfa = await fetch(`${BASE_URL}/api/accounts`, {
    headers: { Cookie: cookieHeader(pendingCookies) }
  });
  assert.equal(blockedBeforeMfa.status, 403, "Protected API must block session until MFA challenge is verified");

  // Complete MFA challenge -> protected API now succeeds (200)
  const verifyChallenge = await fetch(`${BASE_URL}/api/auth/mfa`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Cookie: cookieHeader(pendingCookies) },
    body: JSON.stringify({ action: "verify_challenge", code: generateTotpCode(setupJson.manualSecret) })
  });
  assert.equal(verifyChallenge.status, 200);

  const allowedAfterMfa = await fetch(`${BASE_URL}/api/accounts`, {
    headers: { Cookie: cookieHeader(pendingCookies) }
  });
  assert.equal(allowedAfterMfa.status, 200);

  // Active sessions list & logout from all devices
  const sessRes = await fetch(`${BASE_URL}/api/auth/sessions`, {
    headers: { Cookie: cookieHeader(pendingCookies) }
  });
  assert.equal(sessRes.status, 200);
  const sessJson = await sessRes.json();
  assert.ok(sessJson.sessions.length >= 2);

  const logoutAll = await fetch(`${BASE_URL}/api/auth/logout`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Cookie: cookieHeader(pendingCookies) },
    body: JSON.stringify({ allDevices: true })
  });
  assert.equal(logoutAll.status, 200);

  const afterLogoutAll = await fetch(`${BASE_URL}/api/auth/me`, {
    headers: { Cookie: cookieHeader(cMfa) }
  });
  assert.equal(afterLogoutAll.status, 401, "All device sessions must be revoked");
});

liveTest("Access token strict verification (tampered cookie rejected, Bearer auth works, CSRF Sec-Fetch-Site & Referer blocked)", async () => {
  const email = `at_strict_${Date.now()}@test.local`;
  const signupRes = await fetch(`${BASE_URL}/api/auth/signup`, {
    method: "POST",
    headers: { "Content-Type": "application/json", "x-forwarded-for": randomTestIp() },
    body: JSON.stringify({ name: "AT Strict User", email, password: "AtStrict!2026" })
  });
  assert.equal(signupRes.status, 201);
  const cookies = extractCookies(signupRes).map;
  assert.ok(cookies.postfly_access_token, "postfly_access_token must be issued");

  // 1. Tampered access token alongside valid session cookie MUST be rejected with 401
  const tamperedCookies = { ...cookies, postfly_access_token: `${cookies.postfly_access_token}TAMPER` };
  const tamperedRes = await fetch(`${BASE_URL}/api/auth/me`, {
    headers: { Cookie: cookieHeader(tamperedCookies) }
  });
  assert.equal(tamperedRes.status, 401, "Tampered postfly_access_token must be rejected with 401");

  // 2. Standalone Authorization: Bearer <accessToken> authenticates cleanly
  const bearerOk = await fetch(`${BASE_URL}/api/auth/me`, {
    headers: { Authorization: `Bearer ${cookies.postfly_access_token}` }
  });
  assert.equal(bearerOk.status, 200, "Valid Bearer access token must authenticate");

  // 3. Tampered Bearer token MUST be rejected with 401
  const bearerBad = await fetch(`${BASE_URL}/api/auth/me`, {
    headers: { Authorization: `Bearer ${cookies.postfly_access_token}BAD` }
  });
  assert.equal(bearerBad.status, 401, "Tampered Bearer access token must be rejected with 401");

  // 4. CSRF: Sec-Fetch-Site: cross-site on state-changing API request MUST be blocked (403)
  const csrfCrossSite = await fetch(`${BASE_URL}/api/settings`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Cookie: cookieHeader(cookies),
      "Sec-Fetch-Site": "cross-site"
    },
    body: JSON.stringify({ theme: "dark" })
  });
  assert.equal(csrfCrossSite.status, 403, "Sec-Fetch-Site: cross-site POST must be blocked with 403");

  // 5. CSRF: Untrusted Referer without Origin on state-changing API request MUST be blocked (403)
  const csrfBadReferer = await fetch(`${BASE_URL}/api/settings`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Cookie: cookieHeader(cookies),
      Referer: "https://evil-attacker.example/csrf.html"
    },
    body: JSON.stringify({ theme: "dark" })
  });
  assert.equal(csrfBadReferer.status, 403, "Untrusted Referer POST must be blocked with 403");
});

liveTest("Zero x-user-id bypass: all hardened admin & legacy tenant routes reject spoofed headers (401) and non-admins (403)", async () => {
  const spoofHeaders = { "x-user-id": "usr_admin_spoof", "Content-Type": "application/json" };

  const unauthChecks = [
    ["GET", "/api/admin/coupons"],
    ["GET", "/api/admin/logs"],
    ["POST", "/api/admin/logs", { message: "fake" }],
    ["GET", "/api/admin/subscriptions"],
    ["GET", "/api/admin/system"],
    ["POST", "/api/admin/system", { maintenance: true }],
    ["GET", "/api/admin/scan-clicks"],
    ["POST", "/api/admin/scan-clicks", { fileName: "x.mp4" }],
    ["POST", "/api/admin/send-invoice-email", { userEmail: "victim@example.com" }],
    ["GET", "/api/webhook-logs"],
    ["GET", "/api/analytics"],
    ["GET", "/api/billing/status"],
    ["GET", "/api/settings"],
    ["POST", "/api/settings", { a: 1 }],
    ["GET", "/api/gmb"],
    ["POST", "/api/gmb", { action: "get_locations" }],
    ["GET", "/api/gmb/accounts"],
    ["GET", "/api/upload/auth"],
    ["POST", "/api/razorpay/order", { amount: 100 }],
    ["POST", "/api/razorpay/verify", { razorpay_order_id: "o", razorpay_payment_id: "p", razorpay_signature: "s" }],
    ["POST", "/api/generate-content", { topic: "test" }],
    ["POST", "/api/copyright-scan", { title: "test" }],
    ["GET", "/api/ads/accounts"],
    ["GET", "/api/ads/campaigns"],
    ["POST", "/api/ads/chat", { query: "hi" }]
  ];

  for (const [method, path, body] of unauthChecks) {
    const res = await fetch(`${BASE_URL}${path}`, {
      method,
      headers: spoofHeaders,
      ...(body ? { body: JSON.stringify(body) } : {})
    });
    assert.equal(res.status, 401, `${method} ${path} must reject spoofed x-user-id with 401 (got ${res.status})`);
  }

  // Regular authenticated tenant must receive 403 on all platform admin routes
  const regEmail = `reg_rbac_${Date.now()}@test.local`;
  const regSignup = await fetch(`${BASE_URL}/api/auth/signup`, {
    method: "POST",
    headers: { "Content-Type": "application/json", "x-forwarded-for": randomTestIp() },
    body: JSON.stringify({ name: "Regular Tenant", email: regEmail, password: "Regular!2026" })
  });
  assert.equal(regSignup.status, 201);
  const regCookies = extractCookies(regSignup).map;

  const adminRoutes = [
    ["GET", "/api/admin/coupons"],
    ["GET", "/api/admin/logs"],
    ["GET", "/api/admin/subscriptions"],
    ["GET", "/api/admin/system"],
    ["POST", "/api/admin/send-invoice-email", { userEmail: "x@y.com" }],
    ["GET", "/api/webhook-logs"]
  ];

  for (const [method, path, body] of adminRoutes) {
    const res = await fetch(`${BASE_URL}${path}`, {
      method,
      headers: { "Content-Type": "application/json", Cookie: cookieHeader(regCookies) },
      ...(body ? { body: JSON.stringify(body) } : {})
    });
    assert.equal(res.status, 403, `${method} ${path} must reject non-admin tenant with 403 (got ${res.status})`);
  }
});

test("Atomic single-use email verification token consumption & SMTP helper safety", async () => {
  // Minimal atomic in-memory Mongo-compatible mock DB to test exact atomic filter { tokenHash, used: false, expiresAt: { $gt } }
  const collections = { email_verification_tokens: [], users: [{ userId: "usr_ev_1", email: "ev@test.local", emailVerified: false }] };
  const matches = (doc, filter) =>
    Object.entries(filter).every(([k, v]) => {
      if (v && typeof v === "object" && v.$gt !== undefined) {
        return doc[k] > v.$gt;
      }
      return doc[k] === v;
    });
  const mockDb = {
    collection(name) {
      return {
        async findOne(filter) {
          return collections[name].find((d) => matches(d, filter)) || null;
        },
        async insertOne(doc) {
          collections[name].push({ ...doc });
          return { insertedId: doc.tokenHash || "id" };
        },
        async updateMany(filter, update) {
          let modifiedCount = 0;
          for (const d of collections[name]) {
            if (matches(d, filter)) {
              Object.assign(d, update.$set || {});
              modifiedCount++;
            }
          }
          return { matchedCount: modifiedCount, modifiedCount };
        },
        async updateOne(filter, update) {
          const doc = collections[name].find((d) => matches(d, filter));
          if (!doc) return { matchedCount: 0, modifiedCount: 0 };
          Object.assign(doc, update.$set || {});
          return { matchedCount: 1, modifiedCount: 1 };
        }
      };
    }
  };

  // 1. Issuing a new token invalidates prior unused token
  const first = await issueEmailVerificationToken(mockDb, { userId: "usr_ev_1", email: "ev@test.local" });
  const second = await issueEmailVerificationToken(mockDb, { userId: "usr_ev_1", email: "ev@test.local" });
  const staleRes = await consumeEmailVerificationToken(mockDb, first.rawToken);
  assert.equal(staleRes.ok, false, "Superseded verification token must be rejected");
  assert.equal(staleRes.status, 400);

  // 2. Valid token consumes ONCE and marks user verified; replay MUST fail
  const okRes = await consumeEmailVerificationToken(mockDb, second.rawToken);
  assert.equal(okRes.ok, true);
  assert.equal(collections.users[0].emailVerified, true);

  const replayRes = await consumeEmailVerificationToken(mockDb, second.rawToken);
  assert.equal(replayRes.ok, false, "Replayed verification token must be rejected");
  assert.equal(replayRes.status, 400);

  // 3. Concurrent double-consumption race: only ONE may succeed
  const raceTok = await issueEmailVerificationToken(mockDb, { userId: "usr_ev_1", email: "ev@test.local" });
  const [r1, r2] = await Promise.all([
    consumeEmailVerificationToken(mockDb, raceTok.rawToken),
    consumeEmailVerificationToken(mockDb, raceTok.rawToken)
  ]);
  const successes = [r1, r2].filter((r) => r.ok);
  const failures = [r1, r2].filter((r) => !r.ok);
  assert.equal(successes.length, 1, "Exactly one concurrent verification attempt must succeed");
  assert.equal(failures.length, 1, "Second concurrent verification attempt must fail");

  // 4. Missing/empty token and expired token rejected
  assert.equal((await consumeEmailVerificationToken(mockDb, "")).ok, false);
  const expTok = await issueEmailVerificationToken(mockDb, { userId: "usr_ev_1", email: "ev@test.local" });
  const expRecord = collections.email_verification_tokens.find((d) => d.tokenHash === expTok.tokenHash);
  expRecord.expiresAt = new Date(Date.now() - 60_000).toISOString();
  const expRes = await consumeEmailVerificationToken(mockDb, expTok.rawToken);
  assert.equal(expRes.ok, false, "Expired verification token must be rejected");
  assert.equal(expRes.status, 400);

  // 5. SMTP helpers safely skip when SMTP is unconfigured and dispatch cleanly over real SMTP when configured
  const prevHost = process.env.SMTP_HOST;
  const prevPort = process.env.SMTP_PORT;
  const prevUser = process.env.SMTP_USER;
  const prevPass = process.env.SMTP_PASS;
  const prevEmailUser = process.env.EMAIL_USER;
  const prevEmailPass = process.env.EMAIL_PASS;
  delete process.env.SMTP_USER;
  delete process.env.SMTP_PASS;
  delete process.env.EMAIL_USER;
  delete process.env.EMAIL_PASS;
  try {
    assert.equal(isSmtpConfigured(), false);
    const resetRes = await sendPasswordResetEmail({ toEmail: "ev@test.local", resetToken: "tok_123" });
    assert.equal(resetRes.dispatched, false);
    assert.equal(resetRes.skipped, true);
    const verifyRes = await sendEmailVerificationEmail({ toEmail: "ev@test.local", verificationToken: "tok_456" });
    assert.equal(verifyRes.dispatched, false);
    assert.equal(verifyRes.skipped, true);

    // Local TCP mock SMTP server to verify real SMTP transport end-to-end
    const received = [];
    const smtpServer = net.createServer((socket) => {
      let inData = false;
      let dataBuf = "";
      let current = { from: "", to: "", data: "" };
      socket.write("220 localhost ESMTP mock\r\n");
      socket.on("data", (chunk) => {
        const str = chunk.toString("utf8");
        if (inData) {
          dataBuf += str;
          if (dataBuf.includes("\r\n.\r\n")) {
            inData = false;
            current.data = dataBuf.split("\r\n.\r\n")[0];
            received.push(current);
            current = { from: "", to: "", data: "" };
            dataBuf = "";
            socket.write("250 2.0.0 OK\r\n");
          }
          return;
        }
        for (const line of str.split("\r\n").filter(Boolean)) {
          const upper = line.toUpperCase();
          if (upper.startsWith("EHLO") || upper.startsWith("HELO")) {
            socket.write("250-localhost\r\n250 AUTH PLAIN LOGIN\r\n");
          } else if (upper.startsWith("AUTH PLAIN")) {
            socket.write("235 2.7.0 Authentication successful\r\n");
          } else if (upper.startsWith("MAIL FROM:")) {
            current.from = line;
            socket.write("250 OK\r\n");
          } else if (upper.startsWith("RCPT TO:")) {
            current.to = line;
            socket.write("250 OK\r\n");
          } else if (upper === "DATA") {
            inData = true;
            socket.write("354 End data with <CR><LF>.<CR><LF>\r\n");
          } else if (upper === "QUIT") {
            socket.write("221 Bye\r\n");
            socket.end();
          } else {
            socket.write("250 OK\r\n");
          }
        }
      });
    });

    await new Promise((resolve) => smtpServer.listen(0, "127.0.0.1", resolve));
    const mockPort = smtpServer.address().port;
    process.env.SMTP_HOST = "127.0.0.1";
    process.env.SMTP_PORT = String(mockPort);
    process.env.SMTP_USER = "noreply@postflyr.local";
    process.env.SMTP_PASS = "test_smtp_secret";

    try {
      assert.equal(isSmtpConfigured(), true);
      const sentReset = await sendPasswordResetEmail({ toEmail: "alice@test.local", resetToken: "reset_tok_live_1" });
      assert.equal(sentReset.success, true);
      assert.equal(sentReset.dispatched, true);

      const sentVerify = await sendEmailVerificationEmail({ toEmail: "bob@test.local", verificationToken: "verify_tok_live_2" });
      assert.equal(sentVerify.success, true);
      assert.equal(sentVerify.dispatched, true);

      assert.equal(received.length, 2);
      assert.match(received[0].to, /alice@test\.local/);
      assert.ok(received[0].data.includes("reset_tok_live_1"));
      assert.match(received[1].to, /bob@test\.local/);
      assert.ok(received[1].data.includes("verify_tok_live_2"));
    } finally {
      await new Promise((resolve) => smtpServer.close(resolve));
    }
  } finally {
    if (prevHost !== undefined) process.env.SMTP_HOST = prevHost; else delete process.env.SMTP_HOST;
    if (prevPort !== undefined) process.env.SMTP_PORT = prevPort; else delete process.env.SMTP_PORT;
    if (prevUser !== undefined) process.env.SMTP_USER = prevUser; else delete process.env.SMTP_USER;
    if (prevPass !== undefined) process.env.SMTP_PASS = prevPass; else delete process.env.SMTP_PASS;
    if (prevEmailUser !== undefined) process.env.EMAIL_USER = prevEmailUser; else delete process.env.EMAIL_USER;
    if (prevEmailPass !== undefined) process.env.EMAIL_PASS = prevEmailPass; else delete process.env.EMAIL_PASS;
  }
});

liveTest("Live verify-email endpoint & single-session logout cookie/session/refresh revocation", async () => {
  // 1. Unauthenticated verify-email request must return 401
  const unauthReq = await fetch(`${BASE_URL}/api/auth/verify-email`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ action: "request" })
  });
  assert.equal(unauthReq.status, 401);

  // 2. Sign up a fresh user
  const email = `logout_ev_${Date.now()}@test.local`;
  const signupRes = await fetch(`${BASE_URL}/api/auth/signup`, {
    method: "POST",
    headers: { "Content-Type": "application/json", "x-forwarded-for": randomTestIp() },
    body: JSON.stringify({ name: "Logout EV User", email, password: "LogoutEv!2026" })
  });
  assert.equal(signupRes.status, 201);
  const cookies = extractCookies(signupRes).map;

  // 3. Authenticated verify-email request succeeds & does not leak raw token in production
  const reqEv = await fetch(`${BASE_URL}/api/auth/verify-email`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Cookie: cookieHeader(cookies) },
    body: JSON.stringify({ action: "request" })
  });
  assert.equal(reqEv.status, 200);
  const reqEvJson = await reqEv.json();
  assert.equal(reqEvJson.success, true);

  if (reqEvJson.devVerificationToken) {
    // Non-production mode: verify live single-use consumption + replay rejection
    const v1 = await fetch(`${BASE_URL}/api/auth/verify-email`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "verify", token: reqEvJson.devVerificationToken })
    });
    assert.equal(v1.status, 200);
    const v2 = await fetch(`${BASE_URL}/api/auth/verify-email`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "verify", token: reqEvJson.devVerificationToken })
    });
    assert.equal(v2.status, 400, "Replayed verify-email token must be rejected with 400");
  }

  // Invalid / missing verify-email tokens must return 400
  const badEv = await fetch(`${BASE_URL}/api/auth/verify-email`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ action: "verify", token: "nonexistent_token_xyz" })
  });
  assert.equal(badEv.status, 400);

  // 4. Before logout, /api/auth/me succeeds (200)
  const meBefore = await fetch(`${BASE_URL}/api/auth/me`, {
    headers: { Cookie: cookieHeader(cookies) }
  });
  assert.equal(meBefore.status, 200);

  // 5. POST /api/auth/logout revokes session and clears all HttpOnly/session cookies
  const logoutRes = await fetch(`${BASE_URL}/api/auth/logout`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Cookie: cookieHeader(cookies) },
    body: JSON.stringify({ allDevices: false })
  });
  assert.equal(logoutRes.status, 200);
  const logoutJson = await logoutRes.json();
  assert.equal(logoutJson.success, true);
  assert.equal(logoutJson.revokedCount, 1);

  const cleared = extractCookies(logoutRes);
  for (const name of [
    "postfly_session",
    "postfly_access_token",
    "postfly_refresh_token",
    "postfly_sa_session",
    "postfly_csrf",
    "postfly_uid"
  ]) {
    assert.ok(
      cleared.raw.some((c) => c.startsWith(`${name}=;`) && /Max-Age=0/i.test(c)),
      `Logout must clear cookie ${name} with Max-Age=0`
    );
  }

  // 6. Replaying revoked session cookie, Bearer access token, or refresh token MUST all return 401
  const meAfterCookie = await fetch(`${BASE_URL}/api/auth/me`, {
    headers: { Cookie: cookieHeader(cookies) }
  });
  assert.equal(meAfterCookie.status, 401, "Revoked session cookie must be rejected with 401 after logout");

  const meAfterBearer = await fetch(`${BASE_URL}/api/auth/me`, {
    headers: { Authorization: `Bearer ${cookies.postfly_access_token}` }
  });
  assert.equal(meAfterBearer.status, 401, "Access token bound to revoked session must be rejected with 401");

  const refreshAfterLogout = await fetch(`${BASE_URL}/api/auth/refresh`, {
    method: "POST",
    headers: { Cookie: `postfly_refresh_token=${cookies.postfly_refresh_token}` }
  });
  assert.equal(refreshAfterLogout.status, 401, "Refresh token must be rejected with 401 after logout");

  // 7. Bearer-only POST /api/auth/logout (without postfly_session cookie) MUST still revoke the server session
  const bearerEmail = `bearer_lo_${Date.now()}@test.local`;
  const bearerSignup = await fetch(`${BASE_URL}/api/auth/signup`, {
    method: "POST",
    headers: { "Content-Type": "application/json", "x-forwarded-for": randomTestIp() },
    body: JSON.stringify({ name: "Bearer Logout User", email: bearerEmail, password: "BearerLo!2026" })
  });
  assert.equal(bearerSignup.status, 201);
  const bearerCookies = extractCookies(bearerSignup).map;

  const bearerLogout = await fetch(`${BASE_URL}/api/auth/logout`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${bearerCookies.postfly_access_token}`
    },
    body: JSON.stringify({ allDevices: false })
  });
  assert.equal(bearerLogout.status, 200);
  const bearerLogoutJson = await bearerLogout.json();
  assert.equal(bearerLogoutJson.revokedCount, 1, "Bearer-only logout must revoke the active session");

  const bearerMeAfter = await fetch(`${BASE_URL}/api/auth/me`, {
    headers: { Authorization: `Bearer ${bearerCookies.postfly_access_token}` }
  });
  assert.equal(bearerMeAfter.status, 401, "Bearer token must be rejected with 401 after Bearer-only logout");

  const bearerRefreshAfter = await fetch(`${BASE_URL}/api/auth/refresh`, {
    method: "POST",
    headers: { Cookie: `postfly_refresh_token=${bearerCookies.postfly_refresh_token}` }
  });
  assert.equal(bearerRefreshAfter.status, 401, "Refresh token must be rejected with 401 after Bearer-only logout");

  // 8. verify-email endpoint enforces rate limiting (429 + Retry-After)
  const rlIp = randomTestIp();
  let got429 = false;
  for (let i = 0; i < 12; i++) {
    const r = await fetch(`${BASE_URL}/api/auth/verify-email`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-forwarded-for": rlIp },
      body: JSON.stringify({ action: "verify", token: `invalid_rl_${i}` })
    });
    if (r.status === 429) {
      assert.ok(r.headers.get("retry-after"), "429 response must include Retry-After header");
      got429 = true;
      break;
    }
  }
  assert.equal(got429, true, "verify-email endpoint must enforce rate limiting (429)");
});
