import test from "node:test";
import assert from "node:assert/strict";
import {dateSpan,localDay,scheduleSlots} from "../lib/calendar.mjs";

test("calendar spans cross year and leap day without duplicate dates",()=>{
  const month=dateSpan(new Date(2026,0,10),"Month").map(localDay);
  assert.equal(month[0],"2025-12-28");
  assert.equal(new Set(month).size,42);
  assert.equal(dateSpan(new Date(2024,1,29),"Week").map(localDay)[4],"2024-02-29");
  assert.equal(dateSpan(new Date(2026,11,31),"Day").length,1);
});
test("bulk time slots preserve local start time, reject invalid, past and oversized batches",()=>{
  const slots=scheduleSlots("2030-01-01T23:45",3,15,0);
  assert.equal(new Date(slots[0]).getHours(),23);
  assert.equal(localDay(new Date(slots[1])),"2030-01-02");
  assert.equal(Date.parse(slots[2])-Date.parse(slots[0]),1800000);
  assert.throws(()=>scheduleSlots("2030-02-30T11:00",1,60,0));
  assert.throws(()=>scheduleSlots("2030-02-01T11:00",26,60,0));
  assert.throws(()=>scheduleSlots("2020-01-01T11:00",1,60,Date.UTC(2021,0,1)));
});
