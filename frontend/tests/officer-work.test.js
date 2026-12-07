// Checks for the Officer Management & Work Distribution rules. Run with:  node tests/officer-work.test.js   (also part of `npm test`)
import assert from "node:assert/strict";
import {
  availabilityLabel, casesLabel, officerOptionLabel, workloadCaption, coverageWidth,
  validateAssignmentForm, historyLine, endReasonLabel, REMARKS_MAX,
} from "../src/utils/officerWork.js";

let n = 0;
const ok = (name, fn) => { fn(); n += 1; console.log(`  ok   ${name}`); };

ok("availability only knows Available and Inactive (no Busy)", () => {
  assert.equal(availabilityLabel("available"), "Available");
  assert.equal(availabilityLabel("inactive"), "Inactive");
  assert.equal(availabilityLabel("busy"), "Unknown");
});
ok("case counts are singular / plural", () => {
  assert.equal(casesLabel(1), "1 active case");
  assert.equal(casesLabel(0), "0 active cases");
});
ok("officer option shows ID, name, designation and current workload", () => {
  assert.equal(officerOptionLabel({ officerId: "OFF-001", name: "Neha Sharma", designation: "Deputy Director", activeCases: 3 }), "OFF-001 - Neha Sharma (Deputy Director) - 3 active cases");
  assert.equal(officerOptionLabel({ officerId: "OFF-002", name: "Amit Singh" }), "OFF-002 - Amit Singh - 0 active cases");
});
ok("workload caption never invents a percentage", () => {
  assert.equal(workloadCaption(null), "");
  assert.equal(workloadCaption({ openGrievances: 0, assignedToOfficers: 0, assignedPercent: null }), "No open grievances in your department right now.");
  assert.equal(workloadCaption({ openGrievances: 4, assignedToOfficers: 2, assignedPercent: 50 }), "50% Assigned - 2 of 4 open grievances have an officer.");
  assert.equal(workloadCaption({ openGrievances: 1, assignedToOfficers: 1, assignedPercent: 100 }), "100% Assigned - 1 of 1 open grievance has an officer.");
});
ok("coverage bar is empty when there is nothing to measure and clamped otherwise", () => {
  assert.equal(coverageWidth(null), 0);
  assert.equal(coverageWidth({ openGrievances: 0, assignedPercent: null }), 0);
  assert.equal(coverageWidth({ openGrievances: 4, assignedPercent: 50 }), 50);
  assert.equal(coverageWidth({ openGrievances: 4, assignedPercent: 140 }), 100);
});
ok("assign form: grievance and officer are required, remarks optional", () => {
  assert.deepEqual(Object.keys(validateAssignmentForm({ grievanceId: "", officerId: "", remarks: "" })).sort(), ["grievanceId", "officerId"]);
  assert.deepEqual(validateAssignmentForm({ grievanceId: "g", officerId: "o", remarks: "" }), {});
});
ok("remarks over the limit are refused", () => {
  assert.ok(validateAssignmentForm({ grievanceId: "g", officerId: "o", remarks: "x".repeat(REMARKS_MAX + 1) }).remarks);
  assert.deepEqual(validateAssignmentForm({ grievanceId: "g", officerId: "o", remarks: "x".repeat(REMARKS_MAX) }), {});
});
ok("reassign form: remarks are mandatory and the officer must change", () => {
  const base = { grievanceId: "g", officerId: "o2", remarks: "On leave" };
  assert.deepEqual(validateAssignmentForm(base, { reassign: true, currentOfficerId: "o1" }), {});
  for (const remarks of ["", "   "]) assert.ok(validateAssignmentForm({ ...base, remarks }, { reassign: true, currentOfficerId: "o1" }).remarks);
  assert.ok(validateAssignmentForm({ ...base, officerId: "o1" }, { reassign: true, currentOfficerId: "o1" }).officerId);
});
ok("history lines read naturally", () => {
  assert.equal(historyLine({ type: "assigned", officer: { officerId: "OFF-001" } }), "Assigned to OFF-001");
  assert.equal(historyLine({ type: "reassigned", officer: { officerId: "OFF-002" }, previousOfficer: { officerId: "OFF-001" } }), "Reassigned from OFF-001 to OFF-002");
  assert.equal(endReasonLabel("department_changed"), "Grievance moved to another department");
  assert.equal(endReasonLabel(null), "");
});
console.log(`\n${n} checks passed`);
