import assert from "node:assert/strict";
import test from "node:test";
import { closeDateControls } from "./close-date.ts";

test("the selected close-of-day date stays enabled while the request is loading", () => {
  assert.deepEqual(closeDateControls(false), { dateDisabled: false, submitDisabled: false });
  assert.deepEqual(closeDateControls(true), { dateDisabled: false, submitDisabled: true });
});
