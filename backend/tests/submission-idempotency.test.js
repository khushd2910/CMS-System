// A retry with the SAME idempotency key returns the grievance already saved, but only when the details are the same.
// Different details under the same key are refused (409), so edits made after a timed-out attempt are never lost
// silently. No database: Grievance, StatusHistory and friends are replaced by tiny fakes.
process.env.JWT_SECRET = process.env.JWT_SECRET || "test-secret";
process.env.NODE_ENV = "test";
delete process.env.SMTP_HOST;

const assert = require("node:assert/strict");
const models = require("../models");
const { createGrievance } = require("../controller/grievance.controller");

const user = { _id: "507f1f77bcf86cd799439011", role: "citizen", name: "Citizen", email: "c@x.test" };
const body = (change = {}) => ({
    title: "Broken streetlight",
    description: "The streetlight on my road has not worked for a week now, please repair it.",
    category: "Electricity",
    declarations: { truth: true, review: true },
    incidentLocation: { district: "Ahmedabad", cityOrTaluka: "Bavla" },
    location: { address: "10 Main Road", city: "Bavla", state: "Gujarat" },
    requestedDepartmentId: "507f1f77bcf86cd799439011",
    idempotencyKey: "submission-key-0123456789",
    ...change,
});

let saved = null; // the one grievance the fake database holds
models.Grievance.create = async (data) => {
    if (saved && data.idempotencyKey === saved.idempotencyKey) {
        throw Object.assign(new Error("E11000 duplicate key idempotencyKey"), { code: 11000, keyPattern: { citizenId: 1, idempotencyKey: 1 } });
    }
    saved = { _id: "507f1f77bcf86cd799439055", status: "submitted", ...data };
    return saved;
};
models.Grievance.findOne = () => ({ select: () => Promise.resolve(saved && { ...saved }) });
models.StatusHistory.exists = async () => true;
models.StatusHistory.create = async (row) => row;
models.Notification.create = async (row) => row;
models.AuditLog.create = async (row) => row;
models.Department.exists = async () => true;

const call = async (payload) => {
    const result = { status: 0, body: null };
    const res = { status(code) { result.status = code; return this; }, json(data) { result.body = data; return this; } };
    await createGrievance({ body: payload, user, ip: "127.0.0.1", headers: {}, get: () => "" }, res, (error) => { throw error; });
    return result;
};

(async () => {
    const first = await call(body());
    assert.equal(first.status, 201, "first submission is created");
    assert.ok(saved.idempotencyHash, "a fingerprint is stored with the key");

    const retry = await call(body());
    assert.equal(retry.status, 200, "the same details retried: the saved grievance is returned");
    assert.equal(retry.body.duplicate, true);
    assert.equal(retry.body.grievance.idempotencyHash, undefined, "the fingerprint is not sent to the browser");

    const fewerFiles = await call(body({ attachmentCount: 0 }));
    assert.equal(fewerFiles.status, 200, "a different number of files is still the same grievance");

    const edited = await call(body({ description: "A completely different and longer description of the problem on my road." }));
    assert.equal(edited.status, 409, "different details under the same key are refused");
    assert.equal(edited.body.code, "SUBMISSION_CHANGED");

    delete saved.idempotencyHash; // a grievance saved before fingerprints existed
    const legacy = await call(body({ title: "Another title entirely" }));
    assert.equal(legacy.status, 200, "an older grievance without a fingerprint behaves as before");

    console.log("submission retry fingerprint: 7 checks passed");
})().catch((error) => { console.error(error); process.exit(1); });
