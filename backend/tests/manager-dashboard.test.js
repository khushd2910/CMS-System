// Offline checks (no database, no network) for GET /api/grievances/manager-dashboard and overdue filtering.
// Run with:  node tests/manager-dashboard.test.js
process.env.JWT_SECRET = process.env.JWT_SECRET || "test-secret";

const assert = require("node:assert/strict");
const Module = require("node:module");

let capturedAggregates = [];
let capturedCountFilters = [];
let capturedDeptFindId = null;
let capturedListFilter = null;

const fakeDeptDoc = { _id: "64b000000000000000000001", name: "Water Supply", code: "WTR", isActive: true };
const fakeStatusCounts = [
    { _id: "assigned", count: 4 },
    { _id: "under_review", count: 2 },
    { _id: "in_progress", count: 3 },
    { _id: "resolved", count: 5 },
    { _id: "closed", count: 1 },
];
const fakeRecentActivity = [
    {
        _id: "h1",
        action: "status_changed",
        oldStatus: "assigned",
        newStatus: "in_progress",
        createdAt: new Date("2026-12-03T09:00:00Z"),
        grievanceId: { _id: "g1", referenceNumber: "GRV-20261203-AAAAAA", title: "Pipe leak", status: "in_progress", priority: "urgent" },
        changedBy: { _id: "m1", name: "Mohan Manager", role: "manager" },
    },
];

const fakeQuery = (rows) => {
    const q = {
        populate: () => q,
        sort: () => q,
        skip: () => q,
        limit: () => q,
        lean: () => Promise.resolve(rows),
        then: (resolve, reject) => Promise.resolve(rows).then(resolve, reject),
    };
    return q;
};

const fakes = {
    "../models": {
        Grievance: {
            aggregate: async (pipeline) => {
                capturedAggregates.push(pipeline);
                if (pipeline[1]?.$group?._id === null) return [{ _id: null, avgMs: 2.5 * 24 * 60 * 60 * 1000 }];
                if (pipeline[1]?.$group?._id?.$dateToString) return [{ _id: "2026-11", count: 3 }];
                return fakeStatusCounts;
            },
            countDocuments: async (filter) => {
                capturedCountFilters.push(filter);
                capturedListFilter = filter;
                if (filter.priority === "urgent") return 2;
                if (filter.createdAt) return 1;
                return 0;
            },
            distinct: async () => ["g1"],
            find: (filter) => {
                capturedListFilter = filter;
                return fakeQuery([]);
            },
        },
        StatusHistory: {
            find: () => fakeQuery(fakeRecentActivity),
        },
        Department: {
            findById: (id) => {
                capturedDeptFindId = id;
                return { select: () => ({ lean: async () => fakeDeptDoc }) };
            },
        },
        User: {
            find: () => {
                const q = {
                    select: () => q,
                    limit: () => q,
                    lean: async () => [{ _id: "c99" }],
                };
                return q;
            },
        },
        Notification: {},
    },
    "../utils/email": {},
    "../utils/audit": { recordAudit: async () => {} },
    jsonwebtoken: {},
};

const realLoad = Module._load;
Module._load = function (request, ...rest) {
    return Object.prototype.hasOwnProperty.call(fakes, request) ? fakes[request] : realLoad.call(this, request, ...rest);
};

const { getManagerDashboard, getManagerReports, listGrievances, exportGrievances } = require("../controller/grievance.controller");
const { requireRole } = require("../middleware/auth");

const resetCaptures = () => {
    capturedAggregates = [];
    capturedCountFilters = [];
    capturedDeptFindId = null;
    capturedListFilter = null;
};

const runDashboard = async (user, query = {}) => {
    resetCaptures();
    const out = { status: 200, body: null };
    const res = { status(code) { out.status = code; return this; }, json(body) { out.body = body; return this; } };
    let error = null;
    await getManagerDashboard({ user, query }, res, (e) => { error = e; });
    assert.equal(error, null, error && error.message);
    return out;
};

const runList = async (user, query = {}) => {
    resetCaptures();
    const out = { status: 200, body: null };
    const res = { status(code) { out.status = code; return this; }, json(body) { out.body = body; return this; } };
    let error = null;
    await listGrievances({ user, query }, res, (e) => { error = e; });
    assert.equal(error, null, error && error.message);
    return { ...out, filter: capturedListFilter };
};

let passed = 0;
const check = async (name, fn) => {
    try { await fn(); passed += 1; console.log(`  ok   ${name}`); }
    catch (e) { console.log(`  FAIL ${name}\n       ${e.message}`); process.exitCode = 1; }
};

const waterId = "64b000000000000000000001";
const roadsId = "64b000000000000000000002";
const manager = { _id: "m1", role: "manager", departmentId: waterId };

(async () => {
    console.log("GET /api/grievances/manager-dashboard");

    await check("route guard allows only manager", () => {
        const gate = requireRole("manager");
        const statusFor = (user) => {
            let status = 200;
            gate({ user }, { status(c) { status = c; return this; }, json() {} }, () => {});
            return status;
        };
        assert.equal(statusFor(manager), 200);
        assert.equal(statusFor({ role: "admin" }), 403);
        assert.equal(statusFor({ role: "citizen" }), 403);
        assert.equal(statusFor({ role: "officer" }), 403);
        assert.equal(statusFor(undefined), 403);
    });

    await check("manager without a department returns safe zeroed payload with no DB query", async () => {
        const r = await runDashboard({ _id: "m2", role: "manager" });
        assert.equal(r.status, 200);
        assert.equal(r.body.hasDepartment, false);
        assert.equal(r.body.department, null);
        assert.deepEqual(r.body.stats, {
            totalAssigned: 0,
            pending: 0,
            underReview: 0,
            inProgress: 0,
            resolved: 0,
            overdue: 0,
            urgent: 0,
        });
        assert.deepEqual(r.body.recentActivity, []);
        assert.equal(capturedDeptFindId, null);
        assert.equal(capturedAggregates.length, 0);
    });

    await check("manager with department receives scoped stats, department info and recent activity", async () => {
        const r = await runDashboard(manager, { departmentId: roadsId });
        assert.equal(r.status, 200);
        assert.equal(r.body.hasDepartment, true);
        assert.equal(capturedDeptFindId, waterId);
        assert.equal(r.body.department.name, "Water Supply");
        assert.deepEqual(r.body.stats, {
            totalAssigned: 15,
            pending: 4,
            underReview: 2,
            inProgress: 3,
            resolved: 6,
            overdue: 1,
            urgent: 2,
        });
        assert.equal(r.body.overdueThresholdDays, 7);
        assert.equal(r.body.recentActivity.length, 1);
        assert.equal(capturedAggregates[0][0].$match.departmentId, waterId);
        assert.equal(capturedCountFilters[0].departmentId, waterId);
        assert.equal(capturedCountFilters[1].departmentId, waterId);
    });

    await check("listGrievances overdue=true keeps manager departmentId scope", async () => {
        const r = await runList(manager, { overdue: "true", departmentId: roadsId });
        assert.equal(r.status, 200);
        assert.equal(r.filter.departmentId, waterId);
        assert.ok(r.filter.createdAt.$lt instanceof Date);
        assert.deepEqual(r.filter.status.$in, ["submitted", "under_review", "assigned", "in_progress"]);
    });

    await check("listGrievances accepts a status group, rejects bad ones, and open=true limits to open cases", async () => {
        const group = await runList(manager, { status: "resolved,closed" });
        assert.equal(group.status, 200);
        assert.deepEqual(group.filter.status.$in, ["resolved", "closed"]);
        assert.equal(group.filter.departmentId, waterId);

        const single = await runList(manager, { status: "resolved" });
        assert.equal(single.filter.status, "resolved");

        const bad = await runList(manager, { status: "resolved,nonsense" });
        assert.equal(bad.status, 400);

        const open = await runList(manager, { priority: "urgent", open: "true" });
        assert.deepEqual(open.filter.status.$in, ["submitted", "under_review", "assigned", "in_progress"]);
    });

    await check("listGrievances date range validates bounds and keeps manager departmentId scope", async () => {
        const bad = await runList(manager, { fromDate: "not-a-date" });
        assert.equal(bad.status, 400);

        const reversed = await runList(manager, { fromDate: "2026-12-10", toDate: "2026-12-01" });
        assert.equal(reversed.status, 400);

        const ok = await runList(manager, { fromDate: "2026-12-01", toDate: "2026-12-03" });
        assert.equal(ok.status, 200);
        assert.equal(ok.filter.departmentId, waterId);
        assert.ok(ok.filter.createdAt.$gte instanceof Date);
        assert.ok(ok.filter.createdAt.$lte instanceof Date);
    });

    await check("listGrievances search includes citizen name and keeps departmentId scope", async () => {
        const r = await runList(manager, { search: "  Rahul  " });
        assert.equal(r.status, 200);
        assert.equal(r.filter.departmentId, waterId);
        const orClauses = r.filter.$and[0].$or;
        assert.ok(orClauses.some((c) => "referenceNumber" in c));
        assert.ok(orClauses.some((c) => "title" in c));
        assert.ok(orClauses.some((c) => "citizenId" in c));
    });

    await check("exportGrievances returns CSV scoped to manager department", async () => {
        resetCaptures();
        const out = { status: 200, headers: {}, body: "" };
        const res = {
            setHeader(k, v) { out.headers[k] = v; },
            status(c) { out.status = c; return this; },
            send(b) { out.body = b; return this; },
            json(b) { out.body = b; return this; },
        };
        await exportGrievances({ user: manager, query: { departmentId: roadsId } }, res, () => {});
        assert.equal(out.status, 200);
        assert.equal(capturedListFilter.departmentId, waterId);
        assert.match(out.headers["Content-Type"], /text\/csv/);
        assert.match(out.body, /^\uFEFF?"Reference Number","Grievance Title"/);
        assert.equal(out.headers["X-Export-Truncated"], "false");
    });

    await check("getManagerReports enforces scope, validates dates and computes summary", async () => {
        resetCaptures();
        const badRes = { status(c) { this.code = c; return this; }, json(b) { this.body = b; return this; }, code: 200 };
        await getManagerReports({ user: manager, query: { fromDate: "2026-12-10", toDate: "2026-12-01" } }, badRes, () => {});
        assert.equal(badRes.code, 400);

        resetCaptures();
        const okRes = { status(c) { this.code = c; return this; }, json(b) { this.body = b; return this; }, code: 200 };
        await getManagerReports({ user: manager, query: { departmentId: roadsId, fromDate: "2026-11-01", toDate: "2026-11-30" } }, okRes, () => {});
        assert.equal(okRes.code, 200);
        assert.equal(okRes.body.hasDepartment, true);
        assert.equal(okRes.body.summary.totalReceived, 15);
        assert.equal(okRes.body.summary.totalResolved, 6);
        assert.equal(okRes.body.summary.resolutionRate, 40);
        assert.equal(okRes.body.summary.avgResolutionDays, 2.5);
        assert.equal(okRes.body.statusDistribution.under_review, 2);
        assert.equal(capturedAggregates[0][0].$match.departmentId, waterId);
        assert.ok(capturedAggregates[0][0].$match.createdAt.$gte instanceof Date);

        // "Resolved per month" follows resolvedAt (not createdAt), and is still limited to this department.
        const resolvedByMonth = capturedAggregates.find((p) => p[1]?.$group?._id?.$dateToString?.date === "$resolvedAt");
        assert.ok(resolvedByMonth, "resolved-per-month pipeline not found");
        assert.equal(resolvedByMonth[0].$match.departmentId, waterId);
        assert.equal(resolvedByMonth[0].$match.createdAt, undefined);
        assert.ok(resolvedByMonth[0].$match.resolvedAt.$gte instanceof Date);
        assert.ok(resolvedByMonth[0].$match.resolvedAt.$lte instanceof Date);

        // With no dates chosen it still needs a resolvedAt value.
        resetCaptures();
        const allRes = { status(c) { this.code = c; return this; }, json(b) { this.body = b; return this; }, code: 200 };
        await getManagerReports({ user: manager, query: {} }, allRes, () => {});
        const allResolved = capturedAggregates.find((p) => p[1]?.$group?._id?.$dateToString?.date === "$resolvedAt");
        assert.deepEqual(allResolved[0].$match.resolvedAt, { $ne: null });
    });

    console.log(`\n${passed} checks passed`);
})();
