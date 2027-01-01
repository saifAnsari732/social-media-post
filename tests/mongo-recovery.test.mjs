import test from "node:test";
import assert from "node:assert/strict";
import { sharedMongoConnection } from "../lib/mongodb.js";

test("concurrent callers share an attempt and the next request recovers after a failure", async () => {
  const cache = {};
  let calls = 0;
  const client = {};
  const connect = async () => {
    if (++calls === 1) throw Error("temporary outage");
    return client;
  };
  const request = () => sharedMongoConnection(cache, connect);
  const first = await Promise.allSettled(Array.from({ length: 10 }, request));
  assert.ok(first.every(result => result.status === "rejected"));
  assert.equal(calls, 1);
  const recovered = await Promise.all(Array.from({ length: 10 }, request));
  assert.ok(recovered.every(result => result === client));
  assert.equal(await request(), client);
  assert.equal(calls, 2);
});
