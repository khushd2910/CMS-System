// Offline checks (no database, no network) for who may list grievances and which statuses accept attachments.
// Run with:  node tests/grievance-list-scope.test.js
// The database layer, e-mail and audit log are replaced with small fakes so the REAL controller, rules and
// middleware code runs and we can see exactly which Mongo filter each role ends up with.
process.env.JWT_SECRET = process.env.JWT_SECRET || "test-secret";

const assert = require("node:assert/strict");
const Module = require("node:module");

let lastFilter = null;
const fakeQuery = (rows) => {
    const q = { populate: () => q, sort: () => q, skip: () => q, limit: () => q, lean: () => Promise.resolve(rows) };
    return q;
};
const fakes = {
    "../models": {
        Grievance: {
            countDocuments: async (filter) => { lastFilter = filter; return 0; },
            find: (filter) => { lastFilter = filter; return fakeQuery([]); },
        },
        StatusHistory: {}, Department: {}, User: {}, Notification: {},
    },
    "../utils/email": {},
    "../utils/audit": { recordAudit: async () => {} },
    jsonwebtoken: {},
};
const realLoad = Module._load;
Module._load = function (request, ...rest) {
    return Object.prototype.hasOwnProperty.call(fakes, request) ? fakes[request] : realLoad.call(this, request, ...rest);
};

const { listGrievances } = require("../controller/grievance.controller");
const { requireRole } = require("../middleware/auth");
const rules = require("../utils/grievance-rules");

const run = async (user, query = {}) => {
    lastFilter = null;
    const out = { status: 200, body: null };
    const res = { status(code) { out.status = code; return this; }, json(body) { out.body = body; return this; } };
    let error = null;
    await listGrievances({ user, query }, res, (e) => { error = e; });
    assert.equal(error, null, error && error.message);
    return { ...out, filter: lastFilter };
};

let passed = 0;
const check = async (name, fn) => {
    try { await fn(); passed += 1; console.log(`  ok   ${name}`); }
    catch (e) { console.log(`  FAIL ${name}\n       ${e.message}`); process.exitCode = 1; }
};

const waterId = "64b000000000000000000001";
const roadsId = "64b000000000000000000002";
const admin = { _id: "a1", role: "admin" };
const citizen = { _id: "c1", role: "citizen" };
const manager = { _id: "m1", role: "manager", departmentId: waterId };

(async () => {
    console.log("GET /api/grievances scope");
    await check("admin: no scope restriction (all grievances)", async () => {
        const r = await run(admin);
        assert.equal(r.status, 200);
        assert.deepEqual(r.filter, {});
    });
    await check("citizen: only their own grievances", async () => {
        const r = await run(citizen);
        assert.equal(r.status, 200);
        assert.deepEqual(r.filter, { citizenId: "c1" });
    });
    await check("manager: only their department", async () => {
        const r = await run(manager);
        assert.equal(r.status, 200);
        assert.deepEqual(r.filter, { departmentId: waterId });
    });
    await check("manager without a department: empty list, no database query", async () => {
        const r = await run({ _id: "m2", role: "manager" });
        assert.equal(r.status, 200);
        assert.deepEqual(r.body.grievances, []);
        assert.equal(r.filter, null);
    });
    await check("department officer (role no longer exists): 403, no database query", async () => {
        const r = await run({ _id: "o1", role: "officer", departmentId: waterId });
        assert.equal(r.status, 403);
        assert.equal(r.filter, null);
    });
    for (const role of ["superadmin", "", undefined, null, "ADMIN", "Admin"]) {
        await check(`unsupported role ${JSON.stringify(role)}: 403, no database query`, async () => {
            const r = await run({ _id: "x", role });
            assert.equal(r.status, 403);
            assert.equal(r.filter, null);
        });
    }
    await check("no user at all: 403", async () => {
        const r = await run(undefined);
        assert.equal(r.status, 403);
    });

    console.log("Query string cannot widen or replace the scope");
    await check("manager cannot pick another department", async () => {
        const r = await run(manager, { departmentId: roadsId });
        assert.equal(r.filter.departmentId, waterId);
    });
    await check("citizen cannot pick another citizen or department", async () => {
        const r = await run(citizen, { citizenId: "c2", departmentId: roadsId });
        assert.equal(r.filter.citizenId, "c1");
        assert.equal(r.filter.departmentId, undefined);
    });
    await check("admin may narrow by department", async () => {
        const r = await run(admin, { departmentId: roadsId });
        assert.equal(r.filter.departmentId, roadsId);
    });
    await check("admin: malformed department filter -> 400", async () => {
        assert.equal((await run(admin, { departmentId: "not-an-id" })).status, 400);
        assert.equal((await run(admin, { departmentId: { $ne: "x" } })).status, 400);
    });
    await check("status/priority operators are refused (no NoSQL operator injection)", async () => {
        assert.equal((await run(admin, { status: { $ne: "closed" } })).status, 400);
        assert.equal((await run(admin, { priority: { $ne: "low" } })).status, 400);
    });
    await check("status, priority and search narrow results but keep the scope", async () => {
        const r = await run(manager, { status: "assigned", priority: "high", search: "pipe" });
        assert.equal(r.filter.status, "assigned");
        assert.equal(r.filter.priority, "high");
        assert.equal(r.filter.departmentId, waterId);
        assert.ok(Array.isArray(r.filter.$and));
    });
    await check("citizen withdrawn filter matches only citizen withdrawals", async () => {
        const r = await run(citizen, { status: "withdrawn" });
        assert.deepEqual(r.filter, { status: "closed", withdrawnAt: { $ne: null }, citizenId: "c1" });
    });
    await check("citizen closed filter excludes withdrawn grievances", async () => {
        const r = await run(citizen, { status: "closed" });
        assert.deepEqual(r.filter, { status: "closed", withdrawnAt: null, citizenId: "c1" });
    });
    await check("staff cannot use the citizen-only withdrawn filter", async () => {
        assert.equal((await run(manager, { status: "withdrawn" })).status, 400);
    });

    console.log("requireRole on the list route");
    const gate = requireRole("admin", "manager", "citizen");
    const gateStatus = (user) => {
        let status = 200;
        gate({ user }, { status(c) { status = c; return this; }, json() {} }, () => {});
        return status;
    };
    await check("officer and unknown roles are stopped by the route guard", () => {
        assert.equal(gateStatus({ role: "officer" }), 403);
        assert.equal(gateStatus({ role: "root" }), 403);
        assert.equal(gateStatus(undefined), 403);
        assert.equal(gateStatus(admin), 200);
        assert.equal(gateStatus(manager), 200);
        assert.equal(gateStatus(citizen), 200);
    });

    console.log("Attachment upload statuses (backend rule the admin screen mirrors)");
    const expected = {
        submitted: true, under_review: true, assigned: true, in_progress: true,
        resolved: false, rejected: false, closed: false,
    };
    for (const status of rules.STATUSES) {
        await check(`${status}: upload ${expected[status] ? "allowed" : "refused"}`, () => {
            assert.equal(rules.ATTACHMENT_MUTABLE_STATUSES.includes(status), expected[status]);
        });
    }
    await check("every status is covered by this test", () => {
        assert.deepEqual(Object.keys(expected).sort(), [...rules.STATUSES].sort());
    });

    console.log(`\n${passed} checks passed`);
})();
