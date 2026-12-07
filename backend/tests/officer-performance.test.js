// Offline checks (no MongoDB, no network) for Manager Reports > Officer-wise performance and the public landing-page statistics.
// Run with:  node tests/officer-performance.test.js
//
// The REAL rules (utils/officer-performance.js), the REAL controllers and the REAL router files run. The "../models" module is replaced
// by a tiny in-memory fake that understands only the filter shapes these controllers produce, so this proves the LOGIC
// (department isolation, calculations, filters, CSV, validation, public counts) and NOT how a real MongoDB answers the queries.
process.env.JWT_SECRET = process.env.JWT_SECRET || "test-secret";
const assert = require("node:assert/strict");
const path = require("node:path");

const hex = (n) => n.toString(16).padStart(24, "0");
const D = { water: hex(0xd1), health: hex(0xd2) };
const O = { asha: hex(0xa1), ravi: hex(0xa2), inactiveEmpty: hex(0xa3), inactiveWithCase: hex(0xa4), healthOfficer: hex(0xb1) };
const idStr = (value) => String(value?._id ?? value ?? "");
const day = (text) => new Date(`${text}T12:00:00`);

const db = {
    Officer: [
        { _id: O.asha, officerId: "OFF-001", name: "Asha Patel", status: "active", departmentId: D.water },
        { _id: O.ravi, officerId: "OFF-002", name: "=Ravi Shah", status: "active", departmentId: D.water },
        { _id: O.inactiveEmpty, officerId: "OFF-003", name: "Idle Inactive", status: "inactive", departmentId: D.water },
        { _id: O.inactiveWithCase, officerId: "OFF-004", name: "Old Inactive", status: "inactive", departmentId: D.water },
        { _id: O.healthOfficer, officerId: "OFF-010", name: "Health Officer", status: "active", departmentId: D.health },
    ],
    Grievance: [
        { _id: hex(1), departmentId: D.water, status: "in_progress", createdAt: day("2026-11-05") },
        { _id: hex(2), departmentId: D.water, status: "assigned", createdAt: day("2026-11-10") },
        { _id: hex(3), departmentId: D.water, status: "resolved", createdAt: day("2026-11-12") },
        { _id: hex(4), departmentId: D.water, status: "closed", createdAt: day("2026-12-01") },
        { _id: hex(5), departmentId: D.water, status: "in_progress", createdAt: day("2026-12-02") }, // open, Ravi
        { _id: hex(6), departmentId: D.water, status: "assigned", createdAt: day("2026-12-03") },    // open, NO officer
        { _id: hex(7), departmentId: D.health, status: "in_progress", createdAt: day("2026-11-11") },
        { _id: hex(8), departmentId: D.water, status: "resolved", createdAt: day("2026-10-01") },    // Old Inactive, completed
    ],
    OfficerAssignment: [
        { _id: hex(101), grievanceId: hex(1), officerId: O.asha, departmentId: D.water, isCurrent: true },
        { _id: hex(102), grievanceId: hex(2), officerId: O.asha, departmentId: D.water, isCurrent: true },
        { _id: hex(103), grievanceId: hex(3), officerId: O.asha, departmentId: D.water, isCurrent: true },
        { _id: hex(104), grievanceId: hex(4), officerId: O.ravi, departmentId: D.water, isCurrent: true },
        { _id: hex(105), grievanceId: hex(5), officerId: O.ravi, departmentId: D.water, isCurrent: true },
        { _id: hex(106), grievanceId: hex(7), officerId: O.healthOfficer, departmentId: D.health, isCurrent: true },
        { _id: hex(107), grievanceId: hex(8), officerId: O.inactiveWithCase, departmentId: D.water, isCurrent: true },
        // history only: grievance 1 used to be Ravi's. It must NOT count for Ravi.
        { _id: hex(108), grievanceId: hex(1), officerId: O.ravi, departmentId: D.water, isCurrent: false },
    ],
    Department: [{ _id: D.water, name: "Water Supply", isActive: true }, { _id: D.health, name: "Health", isActive: true }],
};

// ---- fake models ----
const matchValue = (value, condition) => {
    if (condition && typeof condition === "object" && !(condition instanceof Date)) {
        if ("$in" in condition) return condition.$in.map(idStr).includes(idStr(value));
        if ("$gte" in condition || "$lte" in condition) {
            const t = new Date(value).getTime();
            return (!("$gte" in condition) || t >= condition.$gte.getTime()) && (!("$lte" in condition) || t <= condition.$lte.getTime());
        }
        throw new Error(`fake db: unsupported operator ${Object.keys(condition)}`);
    }
    return idStr(value) === idStr(condition);
};
const matches = (record, filter = {}) => Object.entries(filter).every(([key, condition]) => matchValue(record[key], condition));
const model = (name) => ({
    find: (filter) => { const rows = db[name].filter((r) => matches(r, filter)); const api = { select: () => api, lean: async () => rows.map((r) => ({ ...r })) }; return api; },
    findOne: (filter) => { const row = db[name].find((r) => matches(r, filter)); const api = { select: () => api, lean: async () => (row ? { ...row } : null) }; return api; },
    findById: (id) => { const row = db[name].find((r) => idStr(r._id) === idStr(id)); const api = { select: () => api, lean: async () => (row ? { ...row } : null) }; return api; },
    countDocuments: async (filter) => db[name].filter((r) => matches(r, filter)).length,
});
const fakeModels = { Officer: model("Officer"), Grievance: model("Grievance"), OfficerAssignment: model("OfficerAssignment"), Department: model("Department") };
const modelsPath = require.resolve("../models");
require.cache[modelsPath] = { id: modelsPath, filename: modelsPath, loaded: true, exports: fakeModels };

const rules = require("../utils/officer-performance");
const { getOfficerPerformance, exportOfficerPerformance } = require("../controller/manager-officer-report.controller");
const { getPublicStats } = require("../controller/public.controller");
const managerRouter = require("../routes/manager.routes");
const publicRouter = require("../routes/public.routes");

const makeRes = () => {
    const res = { statusCode: 200, headers: {}, body: undefined };
    res.status = (code) => { res.statusCode = code; return res; };
    res.json = (body) => { res.body = body; return res; };
    res.send = (body) => { res.body = body; return res; };
    res.setHeader = (k, v) => { res.headers[k.toLowerCase()] = v; };
    return res;
};
const run = async (handler, { user, query = {} }) => {
    const res = makeRes();
    let error;
    await handler({ user, query }, res, (e) => { error = e; });
    if (error) throw error;
    return res;
};
const waterManager = { _id: hex(901), role: "manager", departmentId: D.water };
const healthManager = { _id: hex(902), role: "manager", departmentId: D.health };
const noDeptManager = { _id: hex(903), role: "manager", departmentId: null };

let passed = 0;
const check = async (name, fn) => {
    try { await fn(); passed += 1; console.log(`  ok   ${name}`); }
    catch (e) { console.log(`  FAIL ${name}\n       ${e.stack.split("\n").slice(0, 3).join("\n       ")}`); process.exitCode = 1; }
};
const byName = (body, name) => body.officers.find((o) => o.name === name);

(async () => {
    console.log("Pure rules");
    await check("rate is rounded completed/total and null when nothing is assigned", () => {
        assert.equal(rules.resolutionRateOf(1, 3), 33);
        assert.equal(rules.resolutionRateOf(2, 3), 67);
        assert.equal(rules.resolutionRateOf(0, 0), null);
    });
    await check("only Assigned / In Progress are active and Resolved / Closed completed; other statuses count only in the total", () => {
        const { rows } = rules.buildOfficerPerformance({
            officers: [{ _id: "o1", officerId: "OFF-001", name: "A", status: "active" }],
            assignments: ["g1", "g2", "g3", "g4", "g5"].map((g) => ({ grievanceId: g, officerId: "o1" })),
            grievances: [{ _id: "g1", status: "assigned" }, { _id: "g2", status: "in_progress" }, { _id: "g3", status: "resolved" }, { _id: "g4", status: "closed" }, { _id: "g5", status: "rejected" }],
        });
        assert.deepEqual([rows[0].totalAssigned, rows[0].activeCases, rows[0].completedCases, rows[0].resolutionRate], [5, 2, 2, 40]);
    });
    await check("assignment status filter keeps whole rows, it never rewrites their figures", () => {
        const rows = [{ activeCases: 2, completedCases: 0 }, { activeCases: 0, completedCases: 3 }, { activeCases: 0, completedCases: 0 }];
        assert.equal(rules.filterByAssignmentStatus(rows, "active").length, 1);
        assert.equal(rules.filterByAssignmentStatus(rows, "completed").length, 1);
        assert.equal(rules.filterByAssignmentStatus(rows, "").length, 3);
    });

    console.log("Officer performance endpoint");
    await check("figures come from CURRENT assignment records and match the definitions", async () => {
        const res = await run(getOfficerPerformance, { user: waterManager });
        assert.equal(res.statusCode, 200);
        const asha = byName(res.body, "Asha Patel");
        assert.deepEqual([asha.totalAssigned, asha.activeCases, asha.completedCases, asha.resolutionRate], [3, 2, 1, 33]);
        const ravi = byName(res.body, "=Ravi Shah");
        assert.deepEqual([ravi.totalAssigned, ravi.activeCases, ravi.completedCases, ravi.resolutionRate], [2, 1, 1, 50]);
    });
    await check("a grievance moved to another officer does not count for the previous officer", async () => {
        const res = await run(getOfficerPerformance, { user: waterManager });
        assert.equal(byName(res.body, "=Ravi Shah").totalAssigned, 2); // history row for grievance 1 is ignored
    });
    await check("inactive officers appear only when they hold cases; empty inactive ones are hidden", async () => {
        const res = await run(getOfficerPerformance, { user: waterManager });
        assert.ok(byName(res.body, "Old Inactive"));
        assert.equal(byName(res.body, "Idle Inactive"), undefined);
    });
    await check("summary totals equal the sum of the rows and unassigned open count is real", async () => {
        const { body } = await run(getOfficerPerformance, { user: waterManager });
        assert.deepEqual(
            [body.summary.totalAssigned, body.summary.activeCases, body.summary.completedCases, body.summary.unassignedOpen],
            [6, 3, 3, 1]
        );
        assert.equal(body.summary.resolutionRate, 50);
    });
    await check("department isolation: another department's officers, grievances and assignments never appear", async () => {
        const { body } = await run(getOfficerPerformance, { user: waterManager });
        assert.equal(byName(body, "Health Officer"), undefined);
        const health = (await run(getOfficerPerformance, { user: healthManager })).body;
        assert.deepEqual(health.officers.map((o) => o.name), ["Health Officer"]);
        assert.equal(health.department.name, "Health");
        assert.equal(health.officers[0].totalAssigned, 1);
    });
    await check("a departmentId in the query string is ignored", async () => {
        const { body } = await run(getOfficerPerformance, { user: waterManager, query: { departmentId: D.health } });
        assert.equal(body.department.name, "Water Supply");
        assert.equal(byName(body, "Health Officer"), undefined);
    });
    await check("manager without a department gets 403", async () => {
        const res = await run(getOfficerPerformance, { user: noDeptManager });
        assert.equal(res.statusCode, 403);
    });
    await check("date range filter uses the grievance submission date", async () => {
        const { body } = await run(getOfficerPerformance, { user: waterManager, query: { fromDate: "2026-12-01", toDate: "2026-12-31" } });
        assert.equal(byName(body, "Asha Patel").totalAssigned, 0);
        assert.equal(byName(body, "Asha Patel").resolutionRate, null);
        assert.equal(byName(body, "=Ravi Shah").totalAssigned, 2);
        assert.equal(body.summary.unassignedOpen, 1);
    });
    await check("invalid / reversed dates are refused", async () => {
        assert.equal((await run(getOfficerPerformance, { user: waterManager, query: { fromDate: "nope" } })).statusCode, 400);
        assert.equal((await run(getOfficerPerformance, { user: waterManager, query: { fromDate: "2026-12-10", toDate: "2026-12-01" } })).statusCode, 400);
    });
    await check("officer filter: own officer works, another department's officer is 404, junk is 400", async () => {
        const own = await run(getOfficerPerformance, { user: waterManager, query: { officerId: O.asha } });
        assert.deepEqual(own.body.officers.map((o) => o.name), ["Asha Patel"]);
        assert.equal(own.body.officerOptions.length, 4); // the drop-down still lists every officer of the department
        assert.equal((await run(getOfficerPerformance, { user: waterManager, query: { officerId: O.healthOfficer } })).statusCode, 404);
        assert.equal((await run(getOfficerPerformance, { user: waterManager, query: { officerId: "not-an-id" } })).statusCode, 400);
    });
    await check("assignment status filter: active / completed / invalid", async () => {
        const active = await run(getOfficerPerformance, { user: waterManager, query: { assignmentStatus: "active" } });
        assert.deepEqual(active.body.officers.map((o) => o.name).sort(), ["=Ravi Shah", "Asha Patel"]);
        const completed = await run(getOfficerPerformance, { user: waterManager, query: { assignmentStatus: "completed" } });
        assert.equal(completed.body.officers.length, 3); // Asha, Ravi and Old Inactive each hold a completed case
        assert.equal((await run(getOfficerPerformance, { user: waterManager, query: { assignmentStatus: "busy" } })).statusCode, 400);
    });
    await check("nothing invented: only the four defined figures per officer, no score or percentage of workload", async () => {
        const { body } = await run(getOfficerPerformance, { user: waterManager });
        assert.deepEqual(Object.keys(body.officers[0]).sort(), ["activeCases", "completedCases", "id", "name", "officerId", "resolutionRate", "status", "totalAssigned"]);
        assert.ok(body.definitions.resolutionRate.includes("Completed Cases divided by Total Assigned"));
    });

    console.log("Officer performance CSV");
    await check("CSV has the table columns, the same figures, a BOM, and guards formula injection", async () => {
        const res = await run(exportOfficerPerformance, { user: waterManager });
        assert.equal(res.headers["content-type"], "text/csv; charset=utf-8");
        assert.ok(res.body.startsWith("\uFEFF"));
        const lines = res.body.slice(1).split("\r\n");
        assert.equal(lines[0], '"Officer ID","Officer","Officer Status","Total Assigned","Active Cases","Completed Cases","Resolution Rate (%)"');
        assert.ok(lines.includes('"OFF-001","Asha Patel","active","3","2","1","33"'));
        assert.ok(lines.includes(`"OFF-002","'=Ravi Shah","active","2","1","1","50"`));
        assert.ok(!res.body.includes("Health Officer"));
    });
    await check("CSV honours the filters, shows N/A for no assignments and refuses bad input", async () => {
        const res = await run(exportOfficerPerformance, { user: waterManager, query: { officerId: O.asha, fromDate: "2026-12-01" } });
        assert.ok(res.body.includes('"OFF-001","Asha Patel","active","0","0","0","N/A"'));
        assert.equal((await run(exportOfficerPerformance, { user: waterManager, query: { officerId: O.healthOfficer } })).statusCode, 404);
        assert.equal((await run(exportOfficerPerformance, { user: noDeptManager })).statusCode, 403);
    });

    console.log("Routes");
    await check("officer performance routes are manager-only, before /officers/:id, and Officer is still not a login role", () => {
        const layers = managerRouter.stack.filter((l) => l.route).map((l) => l.route.path);
        assert.ok(layers.indexOf("/officers/performance") !== -1 && layers.indexOf("/officers/performance") < layers.indexOf("/officers/:id"));
        assert.ok(layers.indexOf("/officers/performance/export") < layers.indexOf("/officers/:id"));
        assert.ok(managerRouter.stack.slice(0, 2).every((l) => !l.route), "authenticate + requireRole('manager') run before every route");
        assert.equal(require("fs").readFileSync(path.join(__dirname, "../routes/admin.routes.js"), "utf8").includes("officers/performance"), false);
    });

    console.log("Public statistics");
    await check("public stats are counts only, with the documented meaning of resolved / pending / departments", async () => {
        const res = await run(getPublicStats, { user: undefined });
        assert.equal(res.statusCode, 200);
        assert.deepEqual(
            [res.body.totalGrievances, res.body.resolvedGrievances, res.body.pendingGrievances, res.body.departments],
            [8, 3, 5, 2]
        );
        assert.deepEqual(Object.keys(res.body).sort(), ["departments", "generatedAt", "pendingGrievances", "resolvedGrievances", "totalGrievances"]);
        assert.equal(res.headers["cache-control"], "public, max-age=60");
    });
    await check("public stats route needs no login", () => {
        const route = publicRouter.stack.find((l) => l.route?.path === "/stats").route;
        assert.equal(route.stack.length, 2); // rate limiter + handler, no authenticate
        assert.ok(route.methods.get);
    });
    await check("inactive departments are not counted publicly", async () => {
        db.Department.push({ _id: hex(0xd3), name: "Closed", isActive: false });
        const res = await run(getPublicStats, { user: undefined });
        assert.equal(res.body.departments, 2);
        db.Department.pop();
    });

    console.log(`\n${passed} checks passed${process.exitCode ? " (some FAILED)" : ""}`);
})();
