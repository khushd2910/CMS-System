// Checks for the Department Management form rules. Run with:  node tests/department-form.test.js   (also part of `npm test`)
import assert from "node:assert/strict";
import { EMPTY_DEPARTMENT_FORM, departmentToForm, formatDate, validateDepartmentForm } from "../src/utils/departmentForm.js";

let n = 0;
const ok = (name, fn) => { fn(); n += 1; console.log(`  ok   ${name}`); };
const good = { ...EMPTY_DEPARTMENT_FORM, name: "Health Dept", contactEmail: "health@nic.in", contactNumber: "079 2325 0000" };

ok("a complete form is valid", () => assert.deepEqual(validateDepartmentForm(good), {}));
ok("only the name is required: contact details may be left out", () => {
  assert.deepEqual(validateDepartmentForm({ ...EMPTY_DEPARTMENT_FORM, name: "PWD" }), {});
});
ok("empty, blank and one-letter names are refused; 101 characters too", () => {
  for (const name of ["", "   ", "A", "x".repeat(101)]) assert.ok(validateDepartmentForm({ ...good, name }).name, JSON.stringify(name));
});
ok("description over 1000 characters is refused, 1000 is fine", () => {
  assert.ok(validateDepartmentForm({ ...good, description: "d".repeat(1001) }).description);
  assert.deepEqual(validateDepartmentForm({ ...good, description: "d".repeat(1000) }), {});
});
ok("bad email and bad phone are refused with their own messages", () => {
  const errors = validateDepartmentForm({ ...good, contactEmail: "nope", contactNumber: "abc" });
  assert.ok(errors.contactEmail && errors.contactNumber);
});
ok("an optional department ID must match the allowed format when typed", () => {
  assert.deepEqual(validateDepartmentForm({ ...good, code: "" }), {});
  assert.deepEqual(validateDepartmentForm({ ...good, code: "dpt-005" }), {});
  assert.ok(validateDepartmentForm({ ...good, code: "!!" }).code);
});
ok("a department record loads into the edit form without turning missing values into the string 'undefined'", () => {
  assert.deepEqual(departmentToForm({ name: "Education" }), { name: "Education", description: "", contactEmail: "", contactNumber: "", isActive: true });
  assert.equal(departmentToForm({ name: "Old", isActive: false }).isActive, false);
});
ok("dates show a dash when missing or invalid", () => {
  assert.equal(formatDate(undefined), "—");
  assert.equal(formatDate("garbage"), "—");
  assert.notEqual(formatDate("2026-12-03T10:00:00Z"), "—");
});

console.log(`\n${n} checks passed`);
