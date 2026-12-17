import test from "node:test";
import assert from "node:assert/strict";
import { hasRetiredDestination,isActiveSocialPlatform } from "../lib/socialPlatforms.mjs";

test("retired TikTok accounts are excluded from active destinations",()=>{
  const accounts = [{ _id:"fb",platform:"facebook" },{ _id:"tt",platform:" TikTok " },{ _id:"ig",platform:"instagram" }];
  assert.deepEqual(accounts.filter(account=>isActiveSocialPlatform(account.platform)).map(account=>account._id),["fb","ig"]);
  assert.equal(hasRetiredDestination(accounts,["ig","tt"]),true);
  assert.equal(hasRetiredDestination(accounts,["fb","ig"]),false);
});
