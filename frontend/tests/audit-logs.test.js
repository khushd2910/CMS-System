// Checks for the Activity Logs helpers. Run with:  node tests/audit-logs.test.js   (also part of `npm test`)
import assert from "node:assert/strict";
import {
  EMPTY_FILTERS, exportFileName, hasActiveFilters, outcomeLabel, roleLabel, targetText, toQuery, userIdentifier, validateFilters,
} from "../src/utils/auditLogs.js";

let n = 0;
const ok = (name, fn) => { fn(); n += 1; console.log(`  ok   ${name}`); };

ok("empty filters send nothing", () => {
  assert.deepEqual(toQuery(EMPTY_FILTERS), {});
  assert.equal(hasActiveFilters(EMPTY_FILTERS), false);
});
ok("only filled filters are sent, trimmed", () => {
  assert.deepEqual(toQuery({ ...EMPTY_FILTERS, search: "  asha ", role: "admin", outcome: "failure" }), { search: "asha", role: "admin", outcome: "failure" });
});
ok("dates add the browser's time-zone offset; no dates, no offset", () => {
  const india = { getTimezoneOffset: () => -330 };
  assert.deepEqual(toQuery({ ...EMPTY_FILTERS, from: "2026-11-01", to: "2026-11-30" }, india), { from: "2026-11-01", to: "2026-11-30", tzOffset: -330 });
  assert.equal("tzOffset" in toQuery({ ...EMPTY_FILTERS, role: "admin" }, india), false);
});
ok("validation: reversed range, bad dates and long search text are refused", () => {
  assert.match(validateFilters({ ...EMPTY_FILTERS, from: "2026-11-20", to: "2026-11-10" }), /must not be later/);
  assert.match(validateFilters({ ...EMPTY_FILTERS, from: "20/11/2026" }), /From date/);
  assert.match(validateFilters({ ...EMPTY_FILTERS, to: "tomorrow" }), /To date/);
  assert.match(validateFilters({ ...EMPTY_FILTERS, search: "x".repeat(101) }), /100 characters/);
});
ok("validation: a good form, a single date and an equal range pass", () => {
  assert.equal(validateFilters(EMPTY_FILTERS), "");
  assert.equal(validateFilters({ ...EMPTY_FILTERS, from: "2026-11-10" }), "");
  assert.equal(validateFilters({ ...EMPTY_FILTERS, from: "2026-11-10", to: "2026-11-10" }), "");
});
ok("readable labels, with a safe fallback for unknown values", () => {
  assert.equal(roleLabel("manager"), "Department Manager");
  assert.equal(roleLabel("admin"), "Administrator");
  assert.equal(outcomeLabel("failure"), "Failed");
  assert.equal(outcomeLabel("something_new"), "something_new");
  assert.equal(roleLabel(undefined), "—");
});
ok("user identifier prefers the signed-in user's e-mail, then the typed one", () => {
  assert.equal(userIdentifier({ userId: { email: "a@nic.in" }, identifier: "typed@x.in" }), "a@nic.in");
  assert.equal(userIdentifier({ identifier: "typed@x.in" }), "typed@x.in");
  assert.equal(userIdentifier({}), "—");
});
ok("target text prefers the grievance reference number", () => {
  assert.equal(targetText({ targetType: "Grievance", targetId: "64b0", targetLabel: "GRV-1" }), "GRV-1");
  assert.equal(targetText({ targetType: "Department", targetId: "64b1" }), "64b1");
  assert.equal(targetText({}), "—");
});
ok("export file name carries the date", () => {
  assert.equal(exportFileName(new Date("2026-12-03T10:00:00Z")), "activity-logs-2026-12-03.csv");
});

console.log(`\n${n} checks passed`);
