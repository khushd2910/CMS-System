// After a citizen verifies a new account e-mail, public tracking must work with the NEW address and stop working
// with the OLD one. No database: User, Grievance and AuditLog are stubbed.
process.env.JWT_SECRET = process.env.JWT_SECRET || "test-secret";
process.env.NODE_ENV = "test";
delete process.env.SMTP_HOST;

const assert = require("node:assert/strict");
const models = require("../models");
const email = require("../utils/email");
email.sendEmailChangedNoticeEmail = async () => ({});

// One grievance whose snapshot e-mail is the old address.
const grievances = [{ _id: "g1", citizenId: "u1", referenceNumber: "GRV-20260101-ABC123", title: "T", category: "Other", status: "submitted", citizenSnapshot: { email: "old@example.test" }, createdAt: new Date(), updatedAt: new Date() }];
models.Grievance.updateMany = async (filter, update) => {
    for (const g of grievances) if (String(g.citizenId) === String(filter.citizenId)) Object.assign(g.citizenSnapshot, { email: update.$set["citizenSnapshot.email"] });
    return { modifiedCount: 1 };
};
models.Grievance.findOne = (filter) => {
    const hit = grievances.find((g) => g.referenceNumber === filter.referenceNumber && g.citizenSnapshot.email === filter["citizenSnapshot.email"]) || null;
    return { populate: async () => hit && { ...hit, departmentId: null } };
};
models.StatusHistory.find = () => ({ sort: () => ({ select: async () => [] }) });
models.AuditLog.create = async (row) => row;

const crypto = require("crypto");
const token = "abc123token";
const user = {
    _id: "u1", name: "Citizen", email: "old@example.test", pendingEmail: "new@example.test", tokenVersion: 0,
    emailChangeTokenHash: crypto.createHash("sha256").update(token).digest("hex"), emailChangeExpires: new Date(Date.now() + 60000),
    async save() { return this; },
};
models.User.findOne = () => ({ select: async () => user });
models.User.exists = async () => null;

const { verifyEmailChange } = require("../controller/auth.controller");
const { trackGrievance } = require("../controller/public.controller");
const call = async (handler, req) => {
    const result = { status: 200, body: null };
    const res = { status(c) { result.status = c; return this; }, json(p) { result.body = p; return this; }, setHeader() { return this; } };
    await handler({ ip: "127.0.0.1", headers: {}, get: () => "", ...req }, res, (e) => { throw e; });
    return result;
};
const track = (mail) => call(trackGrievance, { body: { referenceNumber: "GRV-20260101-ABC123", email: mail } });

(async () => {
    assert.equal((await track("old@example.test")).status, 200);
    assert.equal((await track("new@example.test")).status, 404);
    const changed = await call(verifyEmailChange, { params: { token } });
    assert.equal(changed.status, 200);
    assert.equal((await track("new@example.test")).status, 200, "new e-mail can track old grievances");
    assert.equal((await track("old@example.test")).status, 404, "old e-mail can no longer track");
    console.log("email change and public tracking: 4 checks passed");
})().catch((error) => { console.error(error); process.exit(1); });
