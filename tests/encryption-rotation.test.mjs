import test from "node:test";
import assert from "node:assert/strict";
import { encryptSecret, decryptSecret } from "../lib/security/crypto.js";
import { rotationChanges } from "../lib/security/rotation.mjs";
import { seal, open } from "../lib/social/meta.mjs";

test("rotation authenticates and rewraps old nested fields and social tokens", () => {
  const names = ["ENCRYPTION_MASTER_KEY", "ENCRYPTION_KEY_ID", "ENCRYPTION_LEGACY_KEYS"];
  const original = Object.fromEntries(names.map(k => [k, process.env[k]]));
  try {
    process.env.ENCRYPTION_MASTER_KEY = "test-old-key";
    process.env.ENCRYPTION_KEY_ID = "old";
    delete process.env.ENCRYPTION_LEGACY_KEYS;
    const old = encryptSecret("secret"), token = seal({ access: "secret" });
    process.env.ENCRYPTION_MASTER_KEY = "test-new-key";
    process.env.ENCRYPTION_KEY_ID = "new";
    process.env.ENCRYPTION_LEGACY_KEYS = "old:test-old-key";
    const changes = rotationChanges({ providers: [{ key: old }] }, "settings");
    assert.equal(changes[0].path, "providers.0.key");
    assert.equal(decryptSecret(changes[0].after), "secret");
    assert.match(changes[0].after, /^enc:new:/);
    assert.deepEqual(rotationChanges({ key: changes[0].after }, "settings"), []);
    const social = rotationChanges({ token }, "social_accounts");
    assert.equal(social.length, 1);
    assert.deepEqual(open(social[0].after), { access: "secret" });
    assert.deepEqual(rotationChanges({ token: social[0].after }, "social_accounts"), []);
    assert.throws(() => rotationChanges({ key: "enc:broken" }, "settings"));
    process.env.ENCRYPTION_LEGACY_KEYS = "new:test-old-key";
    assert.throws(() => encryptSecret("secret"), /Duplicate encryption key version/);
  } finally {
    for (const k of names) {
      if (original[k] === undefined) delete process.env[k];
      else process.env[k] = original[k];
    }
  }
});
