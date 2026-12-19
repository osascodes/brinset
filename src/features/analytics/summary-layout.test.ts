import assert from "node:assert/strict";
import test from "node:test";
import { analyticsSummaryColumns, analyticsSummaryGridClass } from "./summary-layout.ts";

test("analytics summary keeps two columns on mobile and three on desktop", () => {
  assert.equal(analyticsSummaryColumns("mobile"), 2);
  assert.equal(analyticsSummaryColumns("tablet"), 2);
  assert.equal(analyticsSummaryColumns("desktop"), 3);
  assert.match(analyticsSummaryGridClass, /grid-cols-2/);
  assert.match(analyticsSummaryGridClass, /lg:grid-cols-3/);
  assert.doesNotMatch(analyticsSummaryGridClass, /grid-cols-1/);
});
