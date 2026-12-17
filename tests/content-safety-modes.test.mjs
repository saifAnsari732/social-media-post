import test from "node:test";
import assert from "node:assert/strict";
import { publishingScanDecision,scanFingerprint,summarizeChecks } from "../lib/contentSafety.mjs";
import { specialistChecks } from "../lib/contentSafetyProviders.mjs";

test("Quick Scan and Full Scan have separate cache and approval fingerprints",()=>{
  const context = { title:"Launch",description:"Caption",tags:"",mediaFingerprint:"media",brand:{ specialistScanning:true },accountIds:["one"] };
  assert.notEqual(scanFingerprint({ ...context,mode:"quick" }),scanFingerprint({ ...context,mode:"full" }));
});

test("Quick Scan never transfers media to specialist providers or counts skipped checks as complete",async ()=>{
  const checks = await specialistChecks({ bytes:Buffer.from("image"),mime:"image/png",enabled:true,mode:"quick",
    fetcher:()=>assert.fail("Quick Scan sent media to a specialist API") });
  assert.equal(checks[0].status,"Not run");
  assert.deepEqual(summarizeChecks([{ status:"AI assessment",risk:0 },...checks]),{
    score:100,coverage:{ completed:1,total:1 },reviewRequired:false
  });
});

test("a Quick Scan cannot satisfy required Full Scan or bypass a Full Scan finding",()=>{
  const quick = { report:{ score:95,reviewRequired:false } };
  const full = { report:{ score:70,reviewRequired:true },review:{ decision:"approved" } };
  assert.match(publishingScanDecision({ quick,requireFull:true }),/Full Scan/);
  assert.equal(publishingScanDecision({ quick,full,requireFull:true }),null);
  assert.match(publishingScanDecision({ quick,full:{ report:{ score:35 } },requireFull:false }),/Critical/);
  assert.match(publishingScanDecision({ quick,full:{ ...full,review:{ decision:"changes_requested" } },requireFull:false }),/requested changes/);
  assert.equal(publishingScanDecision({ quick,requireFull:false }),null);
});
