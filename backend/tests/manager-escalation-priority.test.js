// Offline checks (no database, no network) for three manager fixes:
//   - an escalation cannot be repeated straight away (409), and the summary "overdue" is the dashboard's age indicator
//   - a priority change that lost a race gets 409 and writes nothing
// Run with:  node tests/manager-escalation-priority.test.js
process.env.JWT_SECRET = process.env.JWT_SECRET || "test-secret";
const assert = require("node:assert/strict");
const Module = require("node:module");

const deptId = "64b000000000000000000001";
const grievanceId = "64b0000000000000000000a1";
let recentEscalation = null;
let created = 0;
let casResult = null;
let capturedCasFilter = null;
let capturedCounts = [];
let historyCreated = 0;

const lean = (value) => { const q = { select: () => q, lean: async () => value, then: (a, b) => Promise.resolve(value).then(a, b) }; return q; };
const grievanceDoc = { _id: grievanceId, referenceNumber: "GRV-1", title: "t", status: "in_progress", priority: "medium", departmentId: deptId };

const fakes = {
    "../models": {
        Grievance: {
            findById: () => { const doc = { ...grievanceDoc }; const q = lean(doc); q.populate = () => q; return q; },
            findOneAndUpdate: async (filter) => { capturedCasFilter = filter; return casResult; },
            countDocuments: async (filter) => { capturedCounts.push(filter); return 3; },
        },
        Escalation: {
            distinct: async () => ["a", "b"],
            countDocuments: async () => 5,
            findOne: () => lean(recentEscalation),
            create: async (data) => { created += 1; return { _id: "e1", createdAt: new Date(), ...data }; },
        },
        StatusHistory: { create: async () => { historyCreated += 1; } },
        User: {}, Department: {}, Notification: {},
    },
    "../utils/audit": { recordAudit: async () => {} },
    "../utils/email": {},
    jsonwebtoken: {},
};
const realLoad = Module._load;
Module._load = function (request, ...rest) {
    return Object.prototype.hasOwnProperty.call(fakes, request) ? fakes[request] : realLoad.call(this, request, ...rest);
};

const { createEscalation, getEscalationSummary } = require("../controller/manager-escalation.controller");
const { updateGrievancePriority } = require("../controller/grievance.controller");

const manager = { _id: "m1", role: "manager", departmentId: deptId };
const run = async (handler, req) => {
    const out = { status: 200, body: null };
    const res = { status(c) { out.status = c; return this; }, json(b) { out.body = b; return this; } };
    let error = null;
    await handler({ user: manager, query: {}, body: {}, params: {}, ...req }, res, (e) => { error = e; });
    assert.equal(error, null, error && error.message);
    return out;
};

let passed = 0;
const check = async (name, fn) => {
    try { await fn(); passed += 1; console.log(`  ok   ${name}`); }
    catch (e) { console.log(`  FAIL ${name}\n       ${e.message}`); process.exitCode = 1; }
};

(async () => {
    await check("escalation repeated within the block time answers 409 and saves nothing", async () => {
        recentEscalation = { _id: "old" }; created = 0;
        const r = await run(createEscalation, { body: { grievanceId, remarks: "Still blocked" } });
        assert.equal(r.status, 409);
        assert.equal(r.body.code, "ESCALATION_RECENTLY_RECORDED");
        assert.equal(created, 0);
    });
    await check("escalation with no recent one is recorded", async () => {
        recentEscalation = null; created = 0;
        const r = await run(createEscalation, { body: { grievanceId, remarks: "Needs attention" } });
        assert.equal(r.status, 201);
        assert.equal(created, 1);
    });
    await check("summary overdue is the age indicator (open statuses, older than the threshold)", async () => {
        capturedCounts = [];
        const r = await run(getEscalationSummary, {});
        assert.equal(r.body.overdue.available, true);
        assert.equal(r.body.overdue.count, 3);
        assert.equal(r.body.overdue.thresholdDays, 7);
        const filter = capturedCounts[0];
        assert.deepEqual(filter.status.$in, ["submitted", "under_review", "assigned", "in_progress"]);
        assert.ok(filter.createdAt.$lt instanceof Date);
        assert.equal(r.body.critical.available, false);
    });
    await check("priority change that lost a race answers 409 and writes no history", async () => {
        casResult = null; historyCreated = 0;
        const r = await run(updateGrievancePriority, { params: { id: grievanceId }, body: { priority: "urgent" } });
        assert.equal(r.status, 409);
        assert.equal(r.body.code, "GRIEVANCE_CHANGED");
        assert.equal(historyCreated, 0);
        assert.equal(capturedCasFilter.priority, "medium"); // only swaps if the priority is still what was checked
    });
    await check("priority change that wins is saved with history", async () => {
        casResult = { ...grievanceDoc, priority: "urgent" }; historyCreated = 0;
        const r = await run(updateGrievancePriority, { params: { id: grievanceId }, body: { priority: "urgent" } });
        assert.equal(r.status, 200);
        assert.equal(historyCreated, 1);
    });
    console.log(`\n${passed} checks passed`);
})();
