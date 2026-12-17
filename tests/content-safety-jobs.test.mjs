import test from "node:test";
import assert from "node:assert/strict";
import { claimScan,queueScan,settleScan,SCAN_LEASE_MS } from "../lib/contentSafetyJobs.mjs";

const now = new Date("2026-01-01T10:00:15Z");
const workspace = { organizationId:"workspace-1",userId:"user-1" };
const input = { mediaUrl:"https://example.com/photo.jpg",fields:{ title:"Post" },accountIds:[] };

test("duplicate queue requests reuse the same job within the retry window and tenant",async ()=>{
  const jobs = { findOneAndUpdate:async (filter,update)=>({ ...filter,...update.$setOnInsert }) };
  const first = await queueScan(jobs,workspace,input,now);
  assert.equal(first.status,"queued");
  assert.equal(first._id,(await queueScan(jobs,workspace,input,new Date(now.getTime()+5000)))._id);
  assert.notEqual(first._id,(await queueScan(jobs,{ ...workspace,organizationId:"workspace-2" },input,now))._id);
  assert.notEqual(first._id,(await queueScan(jobs,{ ...workspace,userId:"user-2" },input,now))._id);
});

test("claim accepts only due attempts or expired leases and marks exhausted jobs terminal",async ()=>{
  const calls = [];
  const jobs = {
    updateMany:async (...args)=>calls.push(args),
    findOneAndUpdate:async (...args)=>{ calls.push(args);return args[1].$set; }
  };
  const claim = await claimScan(jobs,now);
  assert.equal(claim.status,"running");
  assert.ok(claim.claim);
  assert.equal(calls[0][0].startedAt.$lte.getTime(),now.getTime()-SCAN_LEASE_MS);
  assert.equal(calls[0][0].attempts.$gte,3);
  assert.equal(calls[1][0].attempts.$lt,3);
  assert.equal(calls[1][0].$or[0].availableAt.$lte,now);
  assert.equal(calls[1][1].$inc.attempts,1);
});

test("retry backs off and settlement only updates the active lease",async ()=>{
  const calls = [];
  const jobs = { updateOne:async (...args)=>calls.push(args) };
  const job = { _id:"job",...workspace,claim:"lease",attempts:2 };
  assert.equal(await settleScan(jobs,job,{ retryable:true,error:"temporary" },now),"queued");
  assert.equal(calls[0][1].$set.availableAt.getTime()-now.getTime(),30000);
  assert.deepEqual(calls[0][0],{ _id:"job",...workspace,status:"running",claim:"lease" });
  assert.equal(await settleScan(jobs,{ ...job,attempts:3 },{ retryable:true,error:"temporary" },now),"failed");
  assert.equal(calls[1][1].$unset.input,"");
  assert.equal(await settleScan(jobs,job,{ fingerprint:"report-id" },now),"completed");
  assert.equal(calls[2][1].$set.fingerprint,"report-id");
});
