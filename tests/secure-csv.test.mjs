import test from "node:test";
import assert from "node:assert/strict";
import { encodeSpreadsheetCsv } from "../lib/secureCsv.mjs";

test("exports quote CSV fields and neutralize spreadsheet formulas", () => {
  assert.equal(encodeSpreadsheetCsv([["Name", "Value"], ['A "quoted", name', "=1+1"], ["  @SUM(A1)", "\tunsafe"]]),
    '"Name","Value"\r\n"A ""quoted"", name","\'=1+1"\r\n"\'  @SUM(A1)","\'\tunsafe"');
});
