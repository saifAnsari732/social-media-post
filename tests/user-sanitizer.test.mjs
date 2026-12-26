import test from "node:test";
import assert from "node:assert/strict";
import { sanitizeUser, validateAdminUserUpdates } from "../lib/security/userSanitizer.mjs";

test("user responses exclude pending and active credentials", () => {
  const user = { userId: "u", email: "u@example.test", mfaEnabled: true, passwordHash: "hash",
    totpSecretEncrypted: "secret", totpPendingSecretEncrypted: "pending",
    totpPendingBackupCodes: ["hash"], totpBackupCodes: ["hash"], refreshToken: "token" };
  assert.deepEqual(sanitizeUser(user), { userId: "u", email: "u@example.test", mfaEnabled: true });
  assert.equal(user.passwordHash, "hash");
});

test("admin updates reject arbitrary fields, operators and invalid values", () => {
  assert.deepEqual(validateAdminUserUpdates({ status: "Suspended" }), { status: "Suspended" });
  for (const input of [{ role: null }, { "role.x": "admin" }, { firebaseUid: "other" },
    { "$set": { role: "admin" } }, { totpPendingSecretEncrypted: "x" }, { status: "unknown" },
    { trialStartDate: "invalid" }, [], {}]) {
    assert.throws(() => validateAdminUserUpdates(input));
  }
});
