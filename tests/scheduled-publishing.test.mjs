import test from "node:test";
import assert from "node:assert/strict";
import { claimDuePost,dispatchAuthorized,futureDate,settleDispatch } from "../lib/scheduledPublishing.mjs";

test("dispatch requires the full server secret", () => {
  const secret = "a".repeat(32);
  assert.equal(dispatchAuthorized(`Bearer ${secret}`,secret),true);
  assert.equal(dispatchAuthorized(`Bearer ${"a".repeat(31)}b`,secret),false);
  assert.equal(dispatchAuthorized("Bearer short","short"),false);
  assert.equal(dispatchAuthorized(null,secret),false);
});

test("schedules require a future instant with a time zone", () => {
  const now = Date.parse("2026-12-17T12:00:00Z");
  assert.equal(futureDate("2026-12-17T19:00:00+05:30",now).toISOString(),"2026-12-17T13:30:00.000Z");
  assert.equal(futureDate("2026-12-17T13:30:00",now),null);
  assert.equal(futureDate("2026-12-17T12:00:00Z",now),null);
});

test("dispatch claims are atomic and settlement is bound to the active tenant claim", async () => {
  const now = new Date("2026-12-17T12:00:00Z");
  const calls = [];
  const posts = {
    async findOneAndUpdate(filter,update,options) {
      calls.push([filter,update,options]);
      return { _id:"post",organizationId:"workspace",...update.$set };
    },
    async updateOne(filter,update) { calls.push([filter,update]); }
  };
  const post = await claimDuePost(posts,now);
  assert.equal(calls[0][0].status,"Scheduled");
  assert.equal(calls[0][0].scheduledDispatchAt.$lte,now);
  assert.equal(post.status,"Publishing");
  await settleDispatch(posts,post,"Review required","Approval expired");
  assert.deepEqual(calls[1][0],{ _id:"post",organizationId:"workspace",status:"Publishing",dispatchToken:post.dispatchToken });
  assert.equal(calls[1][1].$set.status,"Review required");
  assert.equal(calls[1][1].$unset.dispatchToken,"");
});
