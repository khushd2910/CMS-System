// Checks for the Notifications & Announcements helpers. Run with:  node tests/announcements.test.js   (also part of `npm test`)
import assert from "node:assert/strict";
import {
  EMPTY_FORM, formatDay, isRealDay, stateLabel, toForm, toPayload, todayInIndia, validateForm,
} from "../src/utils/announcements.js";

let n = 0;
const ok = (name, fn) => { fn(); n += 1; console.log(`  ok   ${name}`); };
const good = { ...EMPTY_FORM, title: "Portal Maintenance Notice", description: "The portal is down on Sunday.", publishDate: "2026-12-10", expiryDate: "2026-12-12" };
const TODAY = "2026-12-03";

ok("an empty form reports every required field", () => {
  const e = validateForm(EMPTY_FORM, { today: TODAY });
  for (const key of ["title", "description", "publishDate", "expiryDate"]) assert.ok(e[key], key);
});
ok("a complete form has no errors", () => assert.deepEqual(validateForm(good, { today: TODAY }), {}));
ok("title and description limits", () => {
  assert.ok(validateForm({ ...good, title: "ab" }).title);
  assert.ok(validateForm({ ...good, title: "x".repeat(151) }).title);
  assert.ok(validateForm({ ...good, description: "short" }).description);
  assert.ok(validateForm({ ...good, description: "x".repeat(3001) }).description);
  assert.ok(validateForm({ ...good, title: "   " }).title);
});
ok("expiry must be later than publication", () => {
  assert.match(validateForm({ ...good, expiryDate: "2026-12-10" }).expiryDate, /later than the publication date/);
  assert.match(validateForm({ ...good, expiryDate: "2026-12-01" }).expiryDate, /later than/);
});
ok("impossible dates are rejected", () => {
  assert.ok(validateForm({ ...good, publishDate: "2026-02-30" }).publishDate);
  assert.equal(isRealDay("2026-02-28"), true);
  assert.equal(isRealDay("2026-2-28"), false);
});
ok("past dates are refused only when the check is switched on (publishing / changed date on a published item)", () => {
  const past = { ...good, publishDate: "2026-11-01", expiryDate: "2026-11-05" };
  assert.deepEqual(validateForm(past, { today: TODAY }), {}, "a draft may keep old dates");
  assert.ok(validateForm(past, { today: TODAY, checkStart: true }).publishDate);
  assert.ok(validateForm(past, { today: TODAY, checkEnd: true }).expiryDate);
});
ok("a department audience needs a department; all citizens does not", () => {
  assert.ok(validateForm({ ...good, audience: "department" }).departmentId);
  assert.deepEqual(validateForm({ ...good, audience: "department", departmentId: "abc" }), {});
  assert.ok(validateForm({ ...good, audience: "everyone" }).audience);
});
ok("the payload is trimmed and leaves out the department for All Citizens", () => {
  const p = toPayload({ ...good, title: "  Hello there  ", departmentId: "leftover" });
  assert.equal(p.title, "Hello there"); assert.equal("departmentId" in p, false);
  assert.equal(toPayload({ ...good, audience: "department", departmentId: "d1" }).departmentId, "d1");
});
ok("form <-> API values round-trip", () => {
  const form = toForm({ title: "T1x", description: "Some text here", publishDate: "2026-12-10", expiryDate: "2026-12-12", audience: "department", departmentId: "d1" });
  assert.equal(form.departmentId, "d1"); assert.equal(toForm({}).audience, "all_citizens");
});
ok("dates are shown day-month-year as in the wireframe; bad values show a dash", () => {
  assert.equal(formatDay("2025-11-15"), "15-11-2025");
  assert.equal(formatDay(""), "—"); assert.equal(formatDay("garbage"), "—");
});
ok("today in India follows India time, not UTC", () => {
  assert.equal(todayInIndia(new Date("2026-12-03T19:00:00Z")), "2026-12-04"); // 00:30 next day in India
  assert.equal(todayInIndia(new Date("2026-12-03T17:00:00Z")), "2026-12-03");
});
ok("state labels", () => { assert.equal(stateLabel("scheduled"), "Scheduled"); assert.equal(stateLabel(undefined), "—"); });

console.log(`\n${n} checks passed`);
