// Checks for the Officer Management form rules. Run with:  node tests/officer-form.test.js   (also part of `npm test`)
import assert from "node:assert/strict";
import { EMPTY_OFFICER_FORM, officerToForm, validateOfficerForm, statusLabel } from "../src/utils/officerForm.js";

let n = 0;
const ok = (name, fn) => { fn(); n += 1; console.log(`  ok   ${name}`); };
const good = { name: "Neha Sharma", email: "neha@nic.in", contactNumber: "+91 98765 43210", departmentId: "abc", designation: "Deputy Director", status: "active" };

ok("a complete form is valid", () => assert.deepEqual(validateOfficerForm(good), {}));
ok("the empty form reports every required field except the optional contact number", () => {
  const errors = validateOfficerForm(EMPTY_OFFICER_FORM);
  assert.deepEqual(Object.keys(errors).sort(), ["departmentId", "designation", "email", "name"]);
});
ok("contact number may be left out but a bad one is refused", () => {
  assert.deepEqual(validateOfficerForm({ ...good, contactNumber: "" }), {});
  assert.ok(validateOfficerForm({ ...good, contactNumber: "abc" }).contactNumber);
});
ok("name and designation: blank, one letter and 101 characters are refused", () => {
  for (const value of ["", "  ", "A", "x".repeat(101)]) {
    assert.ok(validateOfficerForm({ ...good, name: value }).name, JSON.stringify(value));
    assert.ok(validateOfficerForm({ ...good, designation: value }).designation, JSON.stringify(value));
  }
});
ok("bad emails are refused", () => {
  for (const email of ["nope", "a@b", "a b@c.in"]) assert.ok(validateOfficerForm({ ...good, email }).email, email);
});
ok("a status other than active / inactive is refused", () => assert.ok(validateOfficerForm({ ...good, status: "retired" }).status));
ok("an officer record loads into the form without 'undefined' strings; department object or id both work", () => {
  assert.deepEqual(officerToForm({ name: "A B" }), { name: "A B", email: "", contactNumber: "", departmentId: "", designation: "", status: "active" });
  assert.equal(officerToForm({ departmentId: { _id: "d1", name: "X" } }).departmentId, "d1");
  assert.equal(officerToForm({ departmentId: "d2", status: "inactive" }).status, "inactive");
});
ok("status labels", () => { assert.equal(statusLabel("inactive"), "Inactive"); assert.equal(statusLabel("active"), "Active"); });
console.log(`\n${n} checks passed`);
