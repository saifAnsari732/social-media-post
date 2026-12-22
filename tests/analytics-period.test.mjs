import test from "node:test";
import assert from "node:assert/strict";
import { analyticsSummary } from "../lib/analyticsSummary.mjs";

test("analytics filters periods and builds a UTC publishing heatmap from actual posts", () => {
  const now=Date.parse("2026-12-19T12:00:00Z");
  const posts=[
    {status:"Published",publishedAt:"2026-12-18T09:00:00Z",metrics:{reach:20}},
    {status:"Published",publishedAt:"2026-12-01T09:00:00Z",metrics:{reach:50}},
    {status:"Draft",createdAt:"2026-12-18T09:00:00Z",metrics:{reach:999}},
    {status:"Published",publishedAt:"2026-12-20T09:00:00Z",metrics:{reach:999}}
  ];
  const week=analyticsSummary([],posts,[],{days:7,now});
  const month=analyticsSummary([],posts,[],{days:30,now});
  assert.equal(week.stats.totalReachRaw,20);
  assert.equal(month.stats.totalReachRaw,70);
  assert.equal(week.postingHeatmap.flat().reduce((a,b)=>a+b,0),1);
  assert.equal(month.weeklyActivity.reduce((n,b)=>n+b.posts,0),2);
  assert.equal(analyticsSummary([],[],[],{days:999,now}).rangeDays,30);
  const comparison=analyticsSummary([],[
    {status:"Published",publishedAt:"2026-12-18T09:00:00Z",metrics:{reach:30}},
    {status:"Published",publishedAt:"2026-12-09T09:00:00Z",metrics:{reach:20}}
  ],[],{days:7,now});
  assert.equal(comparison.periodChange.reach,50);
  assert.equal(comparison.periodChange.engagement,null);
});
