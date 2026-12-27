import test from "node:test";
import assert from "node:assert/strict";
import { mediaUploadError, allowsTextOnly } from "../lib/postMedia.mjs";
import { leadScheduleRows } from "../lib/leadSchedules.mjs";
import { bindGmbLocations } from "../lib/gmbPostTargets.mjs";

test("GMB rejects ambiguous locations, mismatched accounts and read-only roles", async () => {
  const accounts = ["a", "b"].map(_id => ({ _id, platform: "gmb" }));
  const rows = [["a", "1"], ["a", "2"], ["b", "3"]].map(([accountDbId, id]) => ({ accountDbId, locationId: "locations/" + id }));
  const db = { collection: () => ({ find: filter => {
    assert.equal(filter.organizationId, "org");
    return { toArray: async () => rows };
  } }) };
  const bind = options => bindGmbLocations(db, "org", accounts, ["a", "b"], options);
  await assert.rejects(bind({}), /Select/);
  await assert.rejects(bind({ locationIds: { a: "3" } }), /Select/);
  assert.deepEqual((await bind({ locationIds: { a: "2" } })).locationIds, { a: "locations/2", b: "locations/3" });
  rows[1].accountRole = "VIEWER";
  await assert.rejects(bind({ locationIds: { a: "2" } }), /management/);
});

test("upload failures cannot silently turn a media post into a text post", () => {
  const file = { type: "image/png", size: 1024, arrayBuffer() {} };
  assert.equal(mediaUploadError(file, null, {}).status, 503);
  assert.equal(mediaUploadError(null, "data:image/png;base64,YQ==", {}).status, 503);
  for (const invalid of [{ ...file, size: 0 }, { ...file, type: "text/html" }, { ...file, size: 105000000 }])
    assert.equal(mediaUploadError(invalid, null, {}).status, 400);
  for (const url of ["data:text/html;base64,YQ==", "blob:invalid", {}, "data:image/png;base64,!"])
    assert.equal(mediaUploadError(null, url, {}).status, 400);
  assert.equal(mediaUploadError(null, "https://example.invalid/media.png", {}), null);
  assert.equal(mediaUploadError(file, null, { IMAGEKIT_PRIVATE_KEY: "test", IMAGEKIT_PUBLIC_KEY: "test", IMAGEKIT_URL_ENDPOINT: "https://example.invalid" }), null);
});

test("only text-capable destinations can schedule without media", () => {
  const accounts = [
    { _id: "1", platform: "gmb" },
    { _id: "2", platform: "youtube" },
    { _id: "3", platform: "facebook" },
    { _id: "4", platform: "linkedin" },
    { _id: "5", platform: "twitter" },
    { _id: "6", platform: "threads" },
    { _id: "7", platform: "instagram" },
    { _id: "8", platform: "pinterest" }
  ];
  for (const ids of [["1"], ["3"], ["4"], ["5"], ["6"], ["1", "3", "4", "5", "6"]]) {
    assert.equal(allowsTextOnly(accounts, ids), true);
  }
  for (const ids of [[], ["2"], ["7"], ["8"], ["1", "2"], ["3", "7"], ["5", "8"], ["missing"]]) {
    assert.equal(allowsTextOnly(accounts, ids), false);
  }
});

test("empty, partial and multiple Google lead schedules remain independently selectable", () => {
  assert.deepEqual(leadScheduleRows([], "").map(j => j.provider), ["meta", "google"]);
  const jobs = [{ provider: "google", customer: "1234567890", enabled: true, lastResult: { success: false } }];
  assert.deepEqual(leadScheduleRows(jobs, "1234567890").map(j => j.enabled), [false, true]);
  assert.equal(leadScheduleRows(jobs, "1234567890")[1].lastResult.success, false);
  assert.equal(leadScheduleRows(jobs, "2345678901")[1].enabled, false);
});
