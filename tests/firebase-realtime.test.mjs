import test from "node:test";
import assert from "node:assert/strict";
import { realtimeDatabaseUrl, realtimeRequest, runRealtimeProbe } from "../lib/firebaseRealtimeCore.mjs";

test("Realtime Database URL is restricted to the configured Firebase project", () => {
  assert.equal(realtimeDatabaseUrl("kisan-app-495111"), "https://kisan-app-495111-default-rtdb.firebaseio.com");
  assert.equal(realtimeDatabaseUrl("demo-postflyr", "https://demo-postflyr-default-rtdb.asia-southeast1.firebasedatabase.app"), "https://demo-postflyr-default-rtdb.asia-southeast1.firebasedatabase.app");
  for (const url of ["https://evil.example", "https://demo-postflyr-default-rtdb.firebaseio.com.evil.example", "http://demo-postflyr-default-rtdb.firebaseio.com", "https://demo-postflyr-default-rtdb.firebaseio.com/path"]) {
    assert.throws(() => realtimeDatabaseUrl("demo-postflyr", url));
  }
  assert.throws(() => realtimeDatabaseUrl("other-project"));
});

test("probe verifies read/write and removes its isolated test record", async () => {
  let stored;
  const methods = [];
  const fetcher = async (url, options) => {
    methods.push(options.method);
    assert.match(url, /\/postflyr\/system\/probes\/[a-f0-9-]+\.json$/);
    assert.equal(options.headers.Authorization, "Bearer test-token");
    if (options.method === "PUT") stored = JSON.parse(options.body);
    const result = stored;
    if (options.method === "DELETE") stored = null;
    return { ok: true, json: async () => result };
  };
  assert.equal((await runRealtimeProbe("https://example.test", "test-token", fetcher)).status, "connected");
  assert.deepEqual(methods, ["PUT", "GET", "DELETE"]);
  assert.equal(stored, null);
});

test("failed read still cleans up and unauthorized requests fail", async () => {
  const methods = [];
  await assert.rejects(runRealtimeProbe("https://example.test", "test-token", async (_, options) => {
    methods.push(options.method);
    return { ok: true, json: async () => ({ id: "wrong" }) };
  }), /verification failed/);
  assert.deepEqual(methods, ["PUT", "GET", "DELETE"]);
  await assert.rejects(realtimeRequest("https://example.test", "", "postflyr/system/overview", "GET"));
  await assert.rejects(realtimeRequest("https://example.test", "test-token", "../other", "GET"));
});
