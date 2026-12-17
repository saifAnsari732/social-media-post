import test from "node:test";
import assert from "node:assert/strict";
import { approvedMediaUrl,digest,publishDecision,scanFingerprint } from "../lib/contentSafety.mjs";

test("scan fingerprint binds exact media, caption, brand, and target accounts", () => {
  const input = { title:"Launch",description:"Product release",tags:"one, two",mediaFingerprint:digest("file"),brand:{ name:"Postflyr",guidelines:"Plain language" },accountIds:["a","b"] };
  const fingerprint = scanFingerprint(input);
  assert.equal(scanFingerprint({ ...input,accountIds:["b","a","a"],tags:["#one","two"] }),fingerprint);
  for (const change of [
    { description:"Changed" }, { mediaFingerprint:digest("replacement") },
    { brand:{ ...input.brand,guidelines:"New branding" } }, { accountIds:["a"] }
  ]) assert.notEqual(scanFingerprint({ ...input,...change }),fingerprint);
});

test("approved media URLs use the configured ImageKit origin and path", () => {
  const endpoint = "https://ik.imagekit.io/workspace";
  assert.equal(approvedMediaUrl(endpoint+"/social_posts/file.png",endpoint).origin,"https://ik.imagekit.io");
  for (const url of [
    "http://ik.imagekit.io/workspace/file.png", "https://example.com/workspace/file.png",
    "https://ik.imagekit.io/workspace-other/file.png", endpoint+"/../other/file.png", endpoint+"/file.png?x=1"
  ]) assert.throws(() => approvedMediaUrl(url,endpoint));
});

test("approval covers missing evidence but cannot override critical findings", () => {
  const approved = { decision:"approved" };
  assert.match(publishDecision(null),/scan is required/);
  assert.match(publishDecision({ report:{ score:85,reviewRequired:true }}),/reviewer/);
  assert.equal(publishDecision({ report:{ score:85,reviewRequired:true },review:approved }),null);
  assert.match(publishDecision({ report:{ score:39,reviewRequired:true },review:approved }),/Critical/);
  assert.match(publishDecision({ report:{ score:95,reviewRequired:false },review:{ decision:"changes_requested" } }),/requested changes/);
});
