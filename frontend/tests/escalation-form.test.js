// Checks for the Escalation Management form rules. Run with:  node tests/escalation-form.test.js   (also part of `npm test`)
import assert from "node:assert/strict";
import { REMARKS_MAX, validateRemarks, validateEscalationForm } from "../src/utils/escalation.js";

let n = 0;
const ok = (name, fn) => { fn(); n += 1; console.log(`  ok   ${name}`); };

ok("remarks are mandatory: empty, spaces, line breaks and non-text are refused", () => {
  for (const value of ["", "   ", "\n \t", undefined, null, 12]) assert.ok(validateRemarks(value), JSON.stringify(value));
});
ok("remarks of 1 and 500 characters are fine, 501 is refused", () => {
  assert.equal(validateRemarks("x"), "");
  assert.equal(validateRemarks("x".repeat(REMARKS_MAX)), "");
  assert.ok(validateRemarks("x".repeat(REMARKS_MAX + 1)));
});
ok("leading and trailing spaces do not count towards the limit", () => {
  assert.equal(validateRemarks(`  ${"x".repeat(REMARKS_MAX)}  `), "");
});
ok("form: a grievance and remarks are both required", () => {
  assert.deepEqual(Object.keys(validateEscalationForm({ grievanceId: "", remarks: "" })).sort(), ["grievanceId", "remarks"]);
  assert.deepEqual(validateEscalationForm({ grievanceId: "abc", remarks: "Delay of 6 days" }), {});
  assert.deepEqual(Object.keys(validateEscalationForm({ grievanceId: "abc", remarks: " " })), ["remarks"]);
});
console.log(`\n${n} checks passed`);
