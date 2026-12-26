import test from "node:test";
import assert from "node:assert/strict";
import { postingRecommendations } from "../lib/postingRecommendations.mjs";

const now = Date.parse("2026-12-26T12:00:00Z");
const row = (date, likes, comments, platform = "instagram") => ({
  platform, published_at: date + "T08:30:00Z",
  data: platform === "facebook"
    ? { likes: { summary: { total_count: likes } }, comments: { summary: { total_count: comments } } }
    : { like_count: likes, comments_count: comments }
});

test("requires known metrics and three distinct dates", () => {
  const rows = [row("2026-12-07", 2, 1), row("2026-12-07", 3, 1), row("2026-12-14", 1, 0),
    row("2026-12-21", 2, undefined), row("2026-12-28", 100, 10)];
  assert.deepEqual(postingRecommendations(rows, { now }), []);
});

test("ranks observed interactions per post and returns future UTC windows", () => {
  const rows = [
    ...["2026-12-07", "2026-12-14", "2026-12-21"].map(d => row(d, 10, 2)),
    ...["2026-12-08", "2026-12-15", "2026-12-22"].map(d => row(d, 1, 1, "facebook")),
    { ...row("2026-12-09", 1000, 1), platform: "youtube" }
  ];
  const result = postingRecommendations(rows, { now });
  assert.equal(result.length, 2);
  assert.deepEqual(result[0], { weekday: 0, hourUtc: 8, posts: 3, distinctDays: 3,
    averageInteractions: 12, nextStart: "2026-12-28T08:00:00.000Z" });
  assert.equal(result[1].averageInteractions, 2);
  assert.ok(result.every(r => Date.parse(r.nextStart) > now));
});

test("zero observed interactions are valid and invalid timestamps are ignored", () => {
  const rows = ["2026-12-07", "2026-12-14", "2026-12-21"].map(d => row(d, 0, 0));
  rows.push({ platform: "instagram", published_at: "invalid", data: {} });
  assert.equal(postingRecommendations(rows, { now })[0].averageInteractions, 0);
});
