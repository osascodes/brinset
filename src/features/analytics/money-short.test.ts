import assert from "node:assert/strict";
import test from "node:test";
import { formatMoneyShort } from "./money-short.ts";

test("chart abbreviations use uppercase K and M without changing the figures", () => {
  assert.equal(formatMoneyShort(450000), "₦450K");
  assert.equal(formatMoneyShort(2200000), "₦2.2M");
  assert.equal(formatMoneyShort(1000000), "₦1M");
  assert.equal(formatMoneyShort(1500), "₦1.5K");
  assert.equal(formatMoneyShort(1050), "₦1.1K");
  assert.equal(formatMoneyShort(999), "₦999");
  assert.equal(formatMoneyShort(10000000), "₦10M");
  assert.equal(formatMoneyShort(-450000), "-₦450K");
  assert.equal(formatMoneyShort(0), "₦0");
});
