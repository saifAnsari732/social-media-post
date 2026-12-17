import test from "node:test";
import assert from "node:assert/strict";
import { parseScanCreditPolicy,readScanCredits,reserveScanCredits,scanCreditPeriod,settleScanCredits } from "../lib/contentSafetyCredits.mjs";

const policy = { monthlyLimit:8,quickCost:1,fullCost:3 };
const fingerprint = "a".repeat(64);
const now = new Date("2026-12-31T22:00:00Z");

test("credit policy validates costs and uses UTC calendar months",()=>{
  assert.deepEqual(parseScanCreditPolicy(),{ monthlyLimit:0,quickCost:1,fullCost:3 });
  assert.throws(()=>parseScanCreditPolicy({ monthlyLimit:20,quickCost:3,fullCost:1 }));
  assert.throws(()=>parseScanCreditPolicy({ monthlyLimit:-1 }));
  assert.equal(scanCreditPeriod(new Date("2027-01-01T00:10:00+05:30")),"2026-12");
  assert.equal(scanCreditPeriod(new Date("2027-01-01T00:10:00Z")),"2027-01");
});

test("credit reservation atomically checks the tenant allowance and absence of an existing hold",async ()=>{
  let captured;
  const collection = {
    findOne:async()=>null,
    updateOne:async()=>{},
    findOneAndUpdate:async (filter,update)=>{ captured = { filter,update };return { _id:"found" }; }
  };
  const hold = await reserveScanCredits(collection,"workspace",policy,"full",fingerprint,now);
  assert.equal(hold.status,"held");
  assert.equal(captured.filter._id,"workspace:2026-12");
  assert.equal(captured.filter.organizationId,"workspace");
  assert.deepEqual(captured.filter.used,{ $lte:5 });
  assert.deepEqual(captured.filter[`entries.${fingerprint}`],{ $exists:false });
  assert.equal(captured.update.$inc.used,3);
});

test("cached reservations are covered, running reservations block duplicate scans, and an empty balance rejects new scans",async ()=>{
  for (const [status,expected] of [["held","busy"],["committed","covered"],[undefined,"exhausted"]]) {
    const collection = {
      findOne:async()=>status ? { entries:{ [fingerprint]:{ status } } } : null,
      updateOne:async()=>{},
      findOneAndUpdate:async()=>null
    };
    assert.equal((await reserveScanCredits(collection,"workspace",policy,"quick",fingerprint,now)).status,expected);
  }
  assert.equal((await reserveScanCredits({}, "workspace",parseScanCreditPolicy(),"full",fingerprint,now)).status,"unmetered");
});

test("refund and settlement target only the matching reservation token",async ()=>{
  const calls = [];
  const collection = { updateOne:async (...args)=>calls.push(args) };
  const lease = { filter:{ _id:"workspace:2026-12",organizationId:"workspace" },key:`entries.${fingerprint}`,
    status:"held",token:"active",cost:3 };
  await settleScanCredits(collection,lease,false);
  await settleScanCredits(collection,lease,true);
  assert.equal(calls[0][0][`${lease.key}.token`],"active");
  assert.equal(calls[0][0][`${lease.key}.status`],"held");
  assert.equal(calls[0][1].$inc.used,-3);
  assert.deepEqual(calls[1][1].$set[lease.key],{ status:"committed",cost:3 });
});

test("expired holds release only their own tenant's reserved credits",async ()=>{
  let writes;
  const collection = {
    findOne:async (_query,options)=>options ? { used:2 } : {
      entries:{ [fingerprint]:{ status:"held",token:"expired",expiresAt:new Date(now-1),cost:3 } }
    },
    bulkWrite:async updates=>{ writes = updates; }
  };
  const remaining = await readScanCredits(collection,"workspace",policy,now);
  assert.equal(writes[0].updateOne.filter.organizationId,"workspace");
  assert.equal(writes[0].updateOne.filter[`entries.${fingerprint}.token`],"expired");
  assert.equal(writes[0].updateOne.update.$inc.used,-3);
  assert.equal(remaining.remaining,6);
});
