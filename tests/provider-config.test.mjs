import test from "node:test";
import assert from "node:assert/strict";
import { providerChecks, googleChannelClient } from "../lib/providerConfig.mjs";
import { runSyncQueues } from "../lib/runSyncQueues.mjs";

test("OAuth secrets can only be reused for the same client", () => {
  const env = { GOOGLE_CLIENT_ID: "a", YOUTUBE_CLIENT_ID: "b", GOOGLE_CLIENT_SECRET: "private" };
  assert.equal(googleChannelClient("youtube", env).clientSecret, undefined);
  assert.equal(googleChannelClient("youtube", { ...env, YOUTUBE_CLIENT_ID: "a" }).clientSecret, "private");
  assert.equal(googleChannelClient("gmb", { YOUTUBE_CLIENT_ID: "b", YOUTUBE_CLIENT_SECRET: "shared" }).clientSecret, "shared");
});

test("diagnostics expose names only and respect separate verification tokens", () => {
  const checks = providerChecks({ META_APP_SECRET: "private", INSTAGRAM_WEBHOOK_VERIFY_TOKEN: "private" }, {});
  assert.ok(!JSON.stringify(checks).includes("private"));
  assert.deepEqual(checks.find(r => r.name === "Instagram events").missing, []);
  assert.deepEqual(checks.find(r => r.name === "Facebook events").missing, ["META_WEBHOOK_VERIFY_TOKEN"]);
});

test("provider failures are reported without blocking leads or disclosing error details", async () => {
  let left = 3;
  const fail = async () => { throw Error("sensitive provider error"); };
  assert.deepEqual(await runSyncQueues({
    social: { schedule: fail, run: fail }, leads: { run: () => left-- > 0 }
  }, Date.now() + 1000), { social: 0, leads: 3, failed: ["social.schedule", "social"], deadlineReached: false });
});
