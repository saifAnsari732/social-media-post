import test from "node:test";
import assert from "node:assert/strict";
import { inspectSocialConnection } from "../lib/socialConnectionCheck.mjs";

test("revoked and mismatched credentials cannot report connected", async () => {
  const account = { platform: "threads", accessToken: "fixture", providerAccountId: "123" };
  const revoked = await inspectSocialConnection(account, async () => Response.json({ error: { code: 190 } }, { status: 401 }));
  assert.equal(revoked.status, "reconnect");
  assert.equal(revoked.connected, false);
  const mismatch = await inspectSocialConnection(account, async () => Response.json({ id: "456" }));
  assert.equal(mismatch.status, "mismatch");
  assert.equal(mismatch.connected, false);
});

test("Google identity and scope do not prove GBP publishing eligibility", async () => {
  const result = await inspectSocialConnection({ platform: "gmb", accessToken: "fixture",
    email: "owner@example.com", grantedScopes: ["https://www.googleapis.com/auth/business.manage"] },
    async () => Response.json({ email: "owner@example.com" }));
  assert.equal(result.status, "reachable");
  assert.equal(result.canPublish, null);
});

test("temporary provider failure preserves authorization without claiming reachability", async () => {
  const result = await inspectSocialConnection({ platform: "threads", accessToken: "fixture" },
    async () => new Response(null, { status: 429 }));
  assert.equal(result.status, "unavailable");
  assert.equal(result.connected, true);
  assert.equal(result.reachable, false);
});
