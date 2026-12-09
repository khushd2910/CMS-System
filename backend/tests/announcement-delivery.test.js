// Offline checks (no MongoDB, no network) for announcement recipients, the contact audit event and the shared overdue setting.
const assert = require("node:assert/strict");
process.env.OVERDUE_DAYS = "10";
const { recipientFilter } = require("../utils/announcement-delivery");
const audit = require("../utils/audit");
const { OVERDUE_DAYS } = require("../utils/overdue");

const dept = "64b7f0f0f0f0f0f0f0f0f0f0";
assert.deepEqual(recipientFilter({ audience: "all_citizens" }), { role: "citizen", isActive: { $ne: false } });
assert.deepEqual(recipientFilter({ audience: "department", departmentId: { _id: dept } }), { role: "manager", isActive: { $ne: false }, departmentId: dept });
assert.ok(audit.EVENTS.includes("contact_message_updated") && audit.EVENT_LABELS.contact_message_updated);
assert.ok(audit.TARGET_TYPES.includes("ContactMessage"));
assert.equal(OVERDUE_DAYS, 10);
console.log("Announcement delivery / audit / overdue checks passed.");
