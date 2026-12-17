import test from "node:test";
import assert from "node:assert/strict";
import { scanMediaType,inspectMedia,fileEvidence } from "../lib/contentSafetyMedia.mjs";
import { specialistChecks } from "../lib/contentSafetyProviders.mjs";

test("WAV is recognized separately and Quick Scan never calls visual specialists",async ()=>{
  const bytes = Buffer.from("524946462400000057415645","hex");
  const mime = scanMediaType(bytes);
  assert.equal(mime,"audio/wav");
  assert.equal(fileEvidence(await inspectMedia(bytes,mime),false)[0].status,"Verified file properties");
  const checks = await specialistChecks({ bytes,mime,mode:"quick",enabled:true,fetcher:()=>assert.fail("unexpected provider call") });
  assert.deepEqual(checks.map(check=>check.status),["Unavailable","Not applicable","Not applicable","Not run"]);
});
