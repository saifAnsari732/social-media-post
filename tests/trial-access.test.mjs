import test from "node:test";
import assert from "node:assert/strict";
import { workspaceAccess, TRIAL_DURATION_MS } from "../lib/billing/accessPolicy.mjs";

test("trial expires exactly five days after signup", () => {
  const start=Date.parse("2026-12-01T10:00:00Z");
  const user={plan:"5-Day Trial",trialStartDate:new Date(start).toISOString()};
  assert.equal(workspaceAccess(user,start).allowed,true);
  assert.equal(workspaceAccess(user,start+TRIAL_DURATION_MS-1).allowed,true);
  assert.equal(workspaceAccess(user,start+TRIAL_DURATION_MS).allowed,false);
  assert.equal(workspaceAccess({...user,trialStartDate:"invalid"},start).allowed,false);
  assert.equal(workspaceAccess({},start).allowed,false);
  assert.equal(workspaceAccess(user,start-1).allowed,false);
});
test("paid access expires and platform administrators retain access", () => {
  const now=Date.parse("2026-12-10T00:00:00Z");
  const user={plan:"Growth",isPaid:true,planExpiresAt:"2026-12-09T00:00:00Z"};
  assert.equal(workspaceAccess(user,now).allowed,false);
  assert.equal(workspaceAccess({...user,planExpiresAt:"2027-01-01T00:00:00Z"},now).allowed,true);
  assert.equal(workspaceAccess(user,now,true).allowed,true);
});
