// Offline checks (no MongoDB, no network) for Department Manager > Officer Management & Work Distribution.
// Run with:  node tests/manager-officers.test.js
//
// HOW IT WORKS - and what it does NOT prove:
//  * The REAL controller (manager-officer.controller.js), the REAL router file, the real requireRole guard, the real
//    rules (utils/officer-assignment.js) and the real grievance-controller hook helper run.
//  * Mongoose / MongoDB / Express / jsonwebtoken are replaced by small in-memory fakes. The fake database understands only the
//    filter shapes this module produces (equality, $in, $nin, $regex, $or) and enforces the "one current assignment per
//    grievance" unique index the way the real partial index would.
//  * So these checks prove the module's LOGIC (department scoping, validation, history, counts). They do NOT prove how a real
//    MongoDB answers the same queries, that the Mongoose schema / index builds, or that JWT authentication works.
//    The same scenarios belong in a database whose name contains "test" (see docs/MANAGER_OFFICER_WORK_DISTRIBUTION.md).
process.env.JWT_SECRET = process.env.JWT_SECRET || "test-secret";
const assert = require("node:assert/strict");
const Module = require("node:module");

// ---------- tiny in-memory database ----------
const hex = (n) => n.toString(16).padStart(24, "0");
const D = { water: hex(0xd1), health: hex(0xd2) };
const idStr = (value) => String(value?._id ?? value ?? "");
const collections = { Officer: [], Grievance: [], OfficerAssignment: [], User: [], Department: [], AuditLog: [] };
const REFS = {
    officerId: "Officer", previousOfficerId: "Officer", grievanceId: "Grievance", assignedBy: "User", endedBy: "User",
    citizenId: "User", departmentId: "Department",
};

const matchValue = (value, condition) => {
    if (condition && typeof condition === "object" && !(condition instanceof Date)) {
        if ("$regex" in condition) return new RegExp(condition.$regex, condition.$options || "").test(String(value ?? ""));
        if ("$in" in condition) return condition.$in.map(idStr).includes(idStr(value));
        if ("$nin" in condition) return !condition.$nin.map(idStr).includes(idStr(value));
        throw new Error(`fake db: unsupported operator ${Object.keys(condition)}`);
    }
    return idStr(value) === idStr(condition);
};
const matches = (record, filter = {}) =>
    Object.entries(filter).every(([key, condition]) =>
        key === "$or" ? condition.some((sub) => matches(record, sub)) : matchValue(record[key], condition));
const compare = (a, b) => {
    const x = a instanceof Date ? a.getTime() : a;
    const y = b instanceof Date ? b.getTime() : b;
    return typeof x === "number" && typeof y === "number" ? x - y : String(x).localeCompare(String(y), undefined, { numeric: true });
};
const withPopulate = (record) => {
    const copy = { ...record };
    Object.defineProperty(copy, "populate", {
        enumerable: false,
        value: async (path) => { copy[path] = resolveRef(path, copy[path]); return copy; },
    });
    return copy;
};
const resolveRef = (path, value) => {
    const found = collections[REFS[path]].find((item) => idStr(item._id) === idStr(value));
    return found ? { ...found } : null;
};
const query = (name, filter, single) => {
    const state = { sort: null, skip: 0, limit: Infinity, populate: [] };
    const api = {
        select: () => api, lean: () => api, collation: () => api,
        sort(spec) { state.sort = spec; return api; },
        skip(n) { state.skip = n; return api; },
        limit(n) { state.limit = n; return api; },
        populate(path) { state.populate.push(path); return api; },
        then(resolve, reject) {
            let rows = collections[name].filter((record) => matches(record, filter));
            if (state.sort) {
                rows = [...rows].sort((a, b) => {
                    for (const [key, dir] of Object.entries(state.sort)) {
                        const result = compare(a[key], b[key]);
                        if (result) return result * dir;
                    }
                    return 0;
                });
            }
            rows = rows.slice(state.skip, state.skip + state.limit).map((record) => {
                const copy = withPopulate(record);
                state.populate.forEach((path) => { copy[path] = resolveRef(path, copy[path]); });
                return copy;
            });
            return Promise.resolve(single ? rows[0] || null : rows).then(resolve, reject);
        },
    };
    return api;
};
const applyUpdate = (record, update) => {
    Object.assign(record, update.$set || {});
    Object.keys(update.$unset || {}).forEach((key) => delete record[key]);
};
let nextId = 0x1000;
let failNextAssignmentCreate = null;
const baseModel = (name) => ({
    find: (filter) => query(name, filter, false),
    findOne: (filter) => query(name, filter, true),
    findById: (id) => query(name, { _id: id }, true),
    countDocuments: async (filter) => collections[name].filter((record) => matches(record, filter)).length,
});
const fakeModels = {
    Officer: baseModel("Officer"),
    Grievance: baseModel("Grievance"),
    AuditLog: { create: async (entry) => { collections.AuditLog.push(entry); } },
    OfficerAssignment: {
        ...baseModel("OfficerAssignment"),
        create: async (doc) => {
            if (failNextAssignmentCreate) { const error = failNextAssignmentCreate; failNextAssignmentCreate = null; throw error; }
            const record = { _id: hex(++nextId), isCurrent: true, assignedAt: new Date(), ...doc };
            if (record.isCurrent && collections.OfficerAssignment.some((item) => item.isCurrent && idStr(item.grievanceId) === idStr(record.grievanceId))) {
                throw Object.assign(new Error("E11000 duplicate key"), { code: 11000 });
            }
            collections.OfficerAssignment.push(record);
            return { ...record };
        },
        findOneAndUpdate: async (filter, update) => {
            const record = collections.OfficerAssignment.find((item) => matches(item, filter));
            if (!record) return null;
            const before = { ...record };
            applyUpdate(record, update);
            return before;
        },
        updateOne: async (filter, update) => {
            const record = collections.OfficerAssignment.find((item) => matches(item, filter));
            if (record) applyUpdate(record, update);
            return { modifiedCount: record ? 1 : 0 };
        },
        updateMany: async (filter, update) => {
            const rows = collections.OfficerAssignment.filter((item) => matches(item, filter));
            rows.forEach((record) => applyUpdate(record, update));
            return { modifiedCount: rows.length };
        },
    },
};

// ---------- stubs for modules that are not installed here ----------
const calls = [];
const makeRouter = () => {
    const router = { stack: [] };
    ["use", "get", "post", "patch"].forEach((method) => { router[method] = (...args) => { router.stack.push({ method, args }); return router; }; });
    return router;
};
const realLoad = Module._load;
Module._load = function (request, parent, ...rest) {
    if (request === "../models") return fakeModels;
    if (request === "express") return { Router: makeRouter };
    if (request === "jsonwebtoken") return { verify: () => ({}) };
    return realLoad.call(this, request, parent, ...rest);
};
// middleware/auth.js needs ../models (User) too; the stub above covers it.
const controller = require("../controller/manager-officer.controller");
const rules = require("../utils/officer-assignment");
const { requireRole } = require("../middleware/auth");
const managerRouter = require("../routes/manager.routes");
// The stub stays installed: audit.js and officer-assignment.js load "../models" lazily, at call time.

// ---------- data ----------
const user = (id, role, departmentId, name) => ({ _id: hex(id), role, departmentId, name });
const USERS = {
    mgrWater: user(0xa1, "manager", D.water, "Water Manager"),
    mgrHealth: user(0xa2, "manager", D.health, "Health Manager"),
    mgrNone: user(0xa3, "manager", undefined, "No Dept Manager"),
    admin: user(0xa4, "admin", undefined, "Admin"),
    citizen: user(0xa5, "citizen", undefined, "Citizen"),
};
const officer = (n, name, contact, departmentId, designation, status = "active") =>
    ({ _id: hex(0x100 + n), officerId: `OFF-${String(n).padStart(3, "0")}`, name, email: `o${n}@nic.in`, contactNumber: contact, departmentId, designation, status });
const O = {
    neha: officer(1, "Neha Sharma", "+91 98765 43210", D.water, "Deputy Director"),
    amit: officer(2, "Amit Singh", "+91 87654 32109", D.water, "Assistant Director"),
    priya: officer(3, "Priya Patel", "+91 76543 21098", D.water, "Section Officer", "inactive"),
    rahul: officer(4, "Rahul Health", "+91 70000 11111", D.health, "Health Officer"),
    meera: officer(5, "Meera Joshi", "+91 70000 22222", D.water, "Clerk"),
};
const grievance = (n, status, departmentId, extra = {}) =>
    ({ _id: hex(0x200 + n), referenceNumber: `GRV-20261204-00000${n}`, title: `Grievance ${n}`, description: "Some description", category: "Water Supply", priority: "medium", status, departmentId, citizenId: hex(0xa5), createdAt: new Date(2026, 10, n), ...extra });
const G = {
    g1: grievance(1, "assigned", D.water),
    g2: grievance(2, "in_progress", D.water),
    g3: grievance(3, "assigned", D.water, { title: "Broken pipe on Station Road" }),
    g4: grievance(4, "resolved", D.water),
    g5: grievance(5, "closed", D.water),
    g6: grievance(6, "assigned", D.water),
    g7: grievance(7, "assigned", D.health),
    g8: grievance(8, "in_progress", D.health),
    g9: grievance(9, "submitted", undefined),
    g10: grievance(10, "rejected", D.water),
};
const assignment = (grievanceKey, officerKey, departmentId, extra = {}) => ({
    _id: hex(++nextId), grievanceId: G[grievanceKey]._id, officerId: O[officerKey]._id, departmentId, assignedBy: USERS.mgrWater._id,
    type: "assigned", isCurrent: true, assignedAt: new Date(2026, 10, 20), ...extra,
});
const reset = () => {
    Object.keys(collections).forEach((key) => { collections[key] = []; });
    collections.Department = [{ _id: D.water, name: "Water Supply", code: "DPT-001" }, { _id: D.health, name: "Health", code: "DPT-002" }];
    collections.User = Object.values(USERS).map((item) => ({ ...item }));
    collections.Officer = Object.values(O).map((item) => ({ ...item }));
    collections.Grievance = Object.values(G).map((item) => ({ ...item }));
    collections.OfficerAssignment = [
        assignment("g1", "amit", D.water),                // active (assigned)
        assignment("g2", "neha", D.water),                // active (in_progress)
        assignment("g4", "neha", D.water),                // completed (resolved)
        assignment("g5", "amit", D.water),                // completed (closed)
        assignment("g10", "neha", D.water),               // rejected: counts as neither
        assignment("g7", "rahul", D.health),              // other department
    ];
    failNextAssignmentCreate = null;
};

// ---------- call helper ----------
const call = async (handler, actor, { query: q = {}, params = {}, body = {} } = {}) => {
    const req = { user: actor, query: q, params, body, ip: "127.0.0.1", get: () => "test-agent" };
    let result = { status: 200, body: undefined };
    let failure;
    const res = { status(code) { result.status = code; return res; }, json(payload) { result.body = payload; return res; } };
    await handler(req, res, (error) => { failure = error; });
    if (failure) throw failure;
    return result;
};

let passed = 0;
const check = async (name, fn) => {
    try { reset(); await fn(); passed += 1; console.log(`  ok   ${name}`); }
    catch (error) { process.exitCode = 1; console.log(`  FAIL ${name}\n       ${error.message}`); }
};
const ids = (list) => list.map((item) => item.officerId || item.referenceNumber);

(async () => {
    // ----- pure rules -----
    await check("rules: availability is Available / Inactive only (no 'Busy')", async () => {
        assert.equal(rules.availabilityOf("active"), "available");
        assert.equal(rules.availabilityOf("inactive"), "inactive");
    });
    await check("rules: formulas return null instead of a made-up number when there is no data", async () => {
        assert.equal(rules.assignedPercent(0, 0), null);
        assert.equal(rules.assignedPercent(2, 4), 50);
        assert.equal(rules.assignedPercent(1, 3), 33);
        assert.equal(rules.shareOfHandling(0, 0), null);
        assert.equal(rules.shareOfHandling(1, 4), 25);
    });
    await check("rules: buildWorkload counts only the department's officers and live statuses", async () => {
        const result = rules.buildWorkload({
            officerIds: ["o1"],
            assignments: [
                { officerId: "o1", grievanceId: "a" }, { officerId: "o1", grievanceId: "b" }, { officerId: "o1", grievanceId: "c" },
                { officerId: "o1", grievanceId: "gone" }, { officerId: "other", grievanceId: "a" },
            ],
            grievances: [{ _id: "a", status: "in_progress" }, { _id: "b", status: "closed" }, { _id: "c", status: "rejected" }],
        });
        assert.deepEqual(result.perOfficer.get("o1"), { active: 1, completed: 1 });
        assert.equal(result.handlingCases, 1);
        assert.equal(result.completedCases, 1);
    });

    // ----- router -----
    await check("router: manager-only guard comes first and only the intended routes exist", async () => {
        const [first, ...routes] = managerRouter.stack;
        assert.equal(first.method, "use");
        assert.equal(first.args.length, 2); // authenticate, requireRole("manager")
        const table = routes.map((entry) => `${entry.method.toUpperCase()} ${entry.args[0]}`);
        assert.deepEqual(table, [
            "GET /officers/active", "GET /officers/workload",
            // Reports > Officer-wise performance (tested in tests/officer-performance.test.js).
            "GET /officers/performance/export", "GET /officers/performance",
            "GET /officers", "GET /officers/:id",
            "GET /assignments/eligible", "GET /assignments/assigned", "GET /assignments/history",
            "POST /assignments/reassign", "POST /assignments",
            // Escalation Management routes (tested in tests/manager-escalations.test.js).
            "GET /escalations/summary", "GET /escalations/history", "GET /escalations/eligible", "GET /escalations", "POST /escalations",
        ]);
        // No PATCH / DELETE / PUT: managers cannot edit officer records or delete history.
        assert.ok(!routes.some((entry) => ["patch", "put", "delete"].includes(entry.method)));
    });
    await check("requireRole('manager') refuses citizens, admins and anonymous callers", async () => {
        const guard = requireRole("manager");
        for (const actor of [USERS.citizen, USERS.admin, undefined]) {
            let status; let nexted = false;
            guard({ user: actor }, { status(code) { status = code; return { json() {} }; } }, () => { nexted = true; });
            assert.equal(status, 403); assert.equal(nexted, false);
        }
        let ok = false; guard({ user: USERS.mgrWater }, {}, () => { ok = true; });
        assert.ok(ok);
    });

    // ----- officers table / summary -----
    await check("officers: manager sees only their department's officers (backend filter)", async () => {
        const water = await call(controller.listOfficers, USERS.mgrWater);
        assert.deepEqual(ids(water.body.officers), ["OFF-001", "OFF-002", "OFF-003", "OFF-005"]);
        const health = await call(controller.listOfficers, USERS.mgrHealth);
        assert.deepEqual(ids(health.body.officers), ["OFF-004"]);
    });
    await check("officers: a departmentId in the query string is ignored", async () => {
        const result = await call(controller.listOfficers, USERS.mgrHealth, { query: { departmentId: D.water } });
        assert.deepEqual(ids(result.body.officers), ["OFF-004"]);
    });
    await check("officers: summary and per-officer counts come from real records", async () => {
        const { body } = await call(controller.listOfficers, USERS.mgrWater);
        assert.deepEqual(body.summary, { totalOfficers: 4, activeOfficers: 3, handlingCases: 2 });
        const row = Object.fromEntries(body.officers.map((item) => [item.officerId, item]));
        assert.deepEqual([row["OFF-001"].activeCases, row["OFF-001"].completedCases], [1, 1]); // rejected g10 not counted
        assert.deepEqual([row["OFF-002"].activeCases, row["OFF-002"].completedCases], [1, 1]);
        assert.deepEqual([row["OFF-005"].activeCases, row["OFF-005"].completedCases], [0, 0]);
        assert.equal(row["OFF-001"].availability, "available");
        assert.equal(row["OFF-003"].availability, "inactive");
        assert.ok(!("password" in row["OFF-001"]));
    });
    await check("officers: other department's cases never leak into the counts", async () => {
        const { body } = await call(controller.listOfficers, USERS.mgrHealth);
        assert.deepEqual(body.summary, { totalOfficers: 1, activeOfficers: 1, handlingCases: 1 });
    });
    await check("officers: search by Officer ID, name and contact number (with or without spaces)", async () => {
        const by = async (search) => ids((await call(controller.listOfficers, USERS.mgrWater, { query: { search } })).body.officers);
        assert.deepEqual(await by("off-002"), ["OFF-002"]);
        assert.deepEqual(await by("priya"), ["OFF-003"]);
        assert.deepEqual(await by("+91 98765"), ["OFF-001"]);
        assert.deepEqual(await by("9876543210"), ["OFF-001"]);
        assert.deepEqual(await by("zzz"), []);
        assert.deepEqual(await by("OFF-004"), []); // another department's officer is not findable
    });
    await check("officers: search text is escaped and length limited", async () => {
        assert.deepEqual((await call(controller.listOfficers, USERS.mgrWater, { query: { search: ".*" } })).body.officers, []);
        assert.equal((await call(controller.listOfficers, USERS.mgrWater, { query: { search: "x".repeat(101) } })).status, 400);
    });
    await check("officers: pagination", async () => {
        const { body } = await call(controller.listOfficers, USERS.mgrWater, { query: { page: "2", limit: "3" } });
        assert.deepEqual(ids(body.officers), ["OFF-005"]);
        assert.deepEqual(body.pagination, { page: 2, limit: 3, total: 4, totalPages: 2 });
    });
    await check("a manager without a department gets 403 on every endpoint", async () => {
        for (const handler of [controller.listOfficers, controller.listAssignableOfficers, controller.getWorkloadSummary, controller.listEligibleGrievances, controller.listAssignedGrievances, controller.listAssignmentHistory, controller.assignGrievance, controller.reassignGrievance]) {
            assert.equal((await call(handler, USERS.mgrNone)).status, 403);
        }
        assert.equal((await call(controller.getOfficer, USERS.mgrNone, { params: { id: O.neha._id } })).status, 403);
    });
    await check("active officers list: same department, active only, with workload", async () => {
        const { body } = await call(controller.listAssignableOfficers, USERS.mgrWater);
        assert.deepEqual(ids(body.officers), ["OFF-001", "OFF-002", "OFF-005"]);
        assert.equal(body.officers[0].activeCases, 1);
    });

    // ----- details -----
    await check("details: own officer is returned with counts and department, nothing sensitive", async () => {
        const { status, body } = await call(controller.getOfficer, USERS.mgrWater, { params: { id: O.neha._id } });
        assert.equal(status, 200);
        assert.equal(body.officer.officerId, "OFF-001");
        assert.equal(body.officer.email, "o1@nic.in");
        assert.equal(body.officer.department.name, "Water Supply");
        assert.deepEqual([body.officer.activeCases, body.officer.completedCases], [1, 1]);
        assert.deepEqual(Object.keys(body.officer).filter((key) => /pass|token|role/i.test(key)), []);
    });
    await check("details: Manager A cannot open Manager B's officer, and bad ids are 404", async () => {
        assert.equal((await call(controller.getOfficer, USERS.mgrWater, { params: { id: O.rahul._id } })).status, 404);
        assert.equal((await call(controller.getOfficer, USERS.mgrWater, { params: { id: "not-an-id" } })).status, 404);
    });

    // ----- workload summary -----
    await check("workload: coverage = open grievances with an officer / all open grievances", async () => {
        const { body } = await call(controller.getWorkloadSummary, USERS.mgrWater);
        // open water grievances: g1, g2, g3, g6 = 4; with an officer: g1, g2 = 2
        assert.deepEqual(
            [body.workload.openGrievances, body.workload.assignedToOfficers, body.workload.unassigned, body.workload.assignedPercent, body.workload.completedCases],
            [4, 2, 2, 50, 2]
        );
        const neha = body.workload.officers.find((item) => item.officerId === "OFF-001");
        assert.deepEqual([neha.activeCases, neha.completedCases, neha.shareOfHandling], [1, 1, 50]);
    });
    await check("workload: no open grievances -> percentage is null, not 0 or 100", async () => {
        collections.Grievance.forEach((item) => { if (idStr(item.departmentId) === D.water) item.status = "closed"; });
        const { body } = await call(controller.getWorkloadSummary, USERS.mgrWater);
        assert.equal(body.workload.assignedPercent, null);
        assert.equal(body.workload.officers.find((item) => item.officerId === "OFF-001").shareOfHandling, null);
    });

    // ----- eligible / assigned lists -----
    await check("eligible grievances: open, same department, no officer yet", async () => {
        const { body } = await call(controller.listEligibleGrievances, USERS.mgrWater);
        assert.deepEqual(ids(body.grievances).sort(), [G.g3.referenceNumber, G.g6.referenceNumber].sort());
        const other = await call(controller.listEligibleGrievances, USERS.mgrHealth);
        assert.deepEqual(ids(other.body.grievances), [G.g8.referenceNumber]); // g7 already has rahul
    });
    await check("eligible grievances: search by reference number or title", async () => {
        const byTitle = await call(controller.listEligibleGrievances, USERS.mgrWater, { query: { search: "station road" } });
        assert.deepEqual(ids(byTitle.body.grievances), [G.g3.referenceNumber]);
        const byRef = await call(controller.listEligibleGrievances, USERS.mgrWater, { query: { search: G.g6.referenceNumber } });
        assert.deepEqual(ids(byRef.body.grievances), [G.g6.referenceNumber]);
    });
    await check("assigned grievances: open ones with their current officer", async () => {
        const { body } = await call(controller.listAssignedGrievances, USERS.mgrWater);
        assert.deepEqual(ids(body.grievances).sort(), [G.g1.referenceNumber, G.g2.referenceNumber].sort());
        const g1 = body.grievances.find((item) => item.referenceNumber === G.g1.referenceNumber);
        assert.equal(g1.currentOfficer.officerId, "OFF-002");
        assert.equal(g1.officerLeftDepartment, false);
    });
    await check("assigned grievances: an officer moved to another department is flagged", async () => {
        collections.Officer.find((item) => item._id === O.amit._id).departmentId = D.health;
        const { body } = await call(controller.listAssignedGrievances, USERS.mgrWater);
        assert.equal(body.grievances.find((item) => item.referenceNumber === G.g1.referenceNumber).officerLeftDepartment, true);
    });

    // ----- assign -----
    await check("assign: works, records who/when/remarks, and does NOT change grievance status or department", async () => {
        const { status, body } = await call(controller.assignGrievance, USERS.mgrWater, { body: { grievanceId: G.g3._id, officerId: O.neha._id, remarks: "Please inspect today" } });
        assert.equal(status, 201);
        assert.match(body.message, /GRV-20261204-000003 was assigned to Neha Sharma \(OFF-001\)/);
        const record = collections.OfficerAssignment.find((item) => item.grievanceId === G.g3._id);
        assert.equal(record.isCurrent, true);
        assert.equal(record.type, "assigned");
        assert.equal(record.assignedBy, USERS.mgrWater._id);
        assert.equal(record.departmentId, D.water);
        assert.equal(record.remarks, "Please inspect today");
        assert.ok(record.assignedAt instanceof Date);
        const stored = collections.Grievance.find((item) => item._id === G.g3._id);
        assert.equal(stored.status, "assigned");
        assert.equal(String(stored.departmentId), D.water);
        assert.equal(collections.AuditLog.at(-1).event, "officer_assigned");
        assert.equal(collections.AuditLog.at(-1).targetId, G.g3._id);
        assert.match(collections.AuditLog.at(-1).details, /OFF-001/);
        assert.ok(!/Please inspect/.test(collections.AuditLog.at(-1).details)); // free text stays out of the audit log
    });
    await check("assign: counts update afterwards", async () => {
        await call(controller.assignGrievance, USERS.mgrWater, { body: { grievanceId: G.g3._id, officerId: O.meera._id } });
        const { body } = await call(controller.listOfficers, USERS.mgrWater);
        assert.equal(body.officers.find((item) => item.officerId === "OFF-005").activeCases, 1);
        assert.equal(body.summary.handlingCases, 3);
    });
    await check("assign: remarks are optional", async () => {
        const { status } = await call(controller.assignGrievance, USERS.mgrWater, { body: { grievanceId: G.g6._id, officerId: O.neha._id } });
        assert.equal(status, 201);
    });
    await check("assign: another department's grievance -> 404, nothing created", async () => {
        const before = collections.OfficerAssignment.length;
        const result = await call(controller.assignGrievance, USERS.mgrWater, { body: { grievanceId: G.g8._id, officerId: O.neha._id } });
        assert.equal(result.status, 404);
        assert.equal(collections.OfficerAssignment.length, before);
    });
    await check("assign: another department's officer -> 404", async () => {
        const result = await call(controller.assignGrievance, USERS.mgrWater, { body: { grievanceId: G.g3._id, officerId: O.rahul._id } });
        assert.equal(result.status, 404);
        assert.equal(collections.OfficerAssignment.filter((item) => item.grievanceId === G.g3._id).length, 0);
    });
    await check("assign: a departmentId in the body cannot be used to reach another department", async () => {
        const result = await call(controller.assignGrievance, USERS.mgrWater, { body: { grievanceId: G.g8._id, officerId: O.rahul._id, departmentId: D.health } });
        assert.equal(result.status, 404);
        assert.equal(collections.OfficerAssignment.filter((item) => item.grievanceId === G.g8._id).length, 0);
    });
    await check("assign: inactive officer is refused", async () => {
        const result = await call(controller.assignGrievance, USERS.mgrWater, { body: { grievanceId: G.g3._id, officerId: O.priya._id } });
        assert.equal(result.status, 400);
        assert.match(result.body.message, /inactive/i);
    });
    await check("assign: resolved / closed / rejected / not-yet-in-department grievances are refused", async () => {
        for (const key of ["g4", "g5", "g10"]) {
            collections.OfficerAssignment = []; // ignore any earlier officer, test the status rule alone
            const result = await call(controller.assignGrievance, USERS.mgrWater, { body: { grievanceId: G[key]._id, officerId: O.neha._id } });
            assert.equal(result.status, 400, key);
        }
        assert.equal((await call(controller.assignGrievance, USERS.mgrWater, { body: { grievanceId: G.g9._id, officerId: O.neha._id } })).status, 404);
    });
    await check("assign: a grievance that already has an officer -> 409 and nothing changes", async () => {
        const result = await call(controller.assignGrievance, USERS.mgrWater, { body: { grievanceId: G.g1._id, officerId: O.neha._id } });
        assert.equal(result.status, 409);
        assert.equal(result.body.code, "ALREADY_ASSIGNED");
        assert.equal(collections.OfficerAssignment.filter((item) => item.grievanceId === G.g1._id && item.isCurrent).length, 1);
    });
    await check("assign: two requests at once -> one wins, the other gets 409 (unique index)", async () => {
        failNextAssignmentCreate = null;
        const body = { grievanceId: G.g3._id, officerId: O.neha._id };
        // Simulate the race: both pass the "already assigned?" check, then the database refuses the second create.
        const realFindOne = fakeModels.OfficerAssignment.findOne;
        fakeModels.OfficerAssignment.findOne = () => ({ then: (resolve) => Promise.resolve(null).then(resolve) });
        const [a, b] = await Promise.all([call(controller.assignGrievance, USERS.mgrWater, { body }), call(controller.assignGrievance, USERS.mgrWater, { body })]);
        fakeModels.OfficerAssignment.findOne = realFindOne;
        assert.deepEqual([a.status, b.status].sort(), [201, 409]);
        assert.equal(collections.OfficerAssignment.filter((item) => item.grievanceId === G.g3._id && item.isCurrent).length, 1);
    });
    await check("assign: bad input is refused", async () => {
        const send = (body) => call(controller.assignGrievance, USERS.mgrWater, { body });
        assert.equal((await send({})).status, 400);
        assert.equal((await send({ grievanceId: "x", officerId: O.neha._id })).status, 400);
        assert.equal((await send({ grievanceId: G.g3._id, officerId: { $ne: null } })).status, 400);
        assert.equal((await send({ grievanceId: G.g3._id, officerId: O.neha._id, remarks: "x".repeat(501) })).status, 400);
        assert.equal((await send({ grievanceId: G.g3._id, officerId: O.neha._id, remarks: 5 })).status, 400);
    });
    await check("assign: a leftover assignment from another department is closed (kept) and replaced", async () => {
        collections.OfficerAssignment.push(assignment("g3", "rahul", D.health)); // stale: grievance later moved to Water by an admin
        const result = await call(controller.assignGrievance, USERS.mgrWater, { body: { grievanceId: G.g3._id, officerId: O.neha._id } });
        assert.equal(result.status, 201);
        const rows = collections.OfficerAssignment.filter((item) => item.grievanceId === G.g3._id);
        assert.equal(rows.length, 2);
        assert.equal(rows.find((item) => item.departmentId === D.health).endReason, "department_changed");
        assert.equal(rows.filter((item) => item.isCurrent).length, 1);
    });

    // ----- reassign -----
    await check("reassign: remarks are mandatory", async () => {
        for (const remarks of [undefined, "", "   "]) {
            const result = await call(controller.reassignGrievance, USERS.mgrWater, { body: { grievanceId: G.g1._id, officerId: O.neha._id, remarks } });
            assert.equal(result.status, 400);
            assert.match(result.body.message, /remarks/i);
        }
    });
    await check("reassign: old record is closed and kept, new record links back to it", async () => {
        const { status, body } = await call(controller.reassignGrievance, USERS.mgrWater, { body: { grievanceId: G.g1._id, officerId: O.neha._id, remarks: "Amit is on leave" } });
        assert.equal(status, 200);
        const rows = collections.OfficerAssignment.filter((item) => item.grievanceId === G.g1._id);
        assert.equal(rows.length, 2);
        const old = rows.find((item) => !item.isCurrent);
        const fresh = rows.find((item) => item.isCurrent);
        assert.equal(old.officerId, O.amit._id);
        assert.equal(old.endReason, "reassigned");
        assert.equal(old.endedBy, USERS.mgrWater._id);
        assert.ok(old.endedAt instanceof Date);
        assert.equal(fresh.officerId, O.neha._id);
        assert.equal(fresh.type, "reassigned");
        assert.equal(fresh.previousAssignmentId, old._id);
        assert.equal(fresh.previousOfficerId, O.amit._id);
        assert.equal(fresh.remarks, "Amit is on leave");
        assert.equal(fresh.assignedBy, USERS.mgrWater._id);
        assert.equal(body.assignment.previousOfficer.officerId, "OFF-002");
        assert.equal(body.assignment.officer.officerId, "OFF-001");
        assert.equal(collections.Grievance.find((item) => item._id === G.g1._id).status, "assigned"); // unchanged
        assert.equal(collections.AuditLog.at(-1).event, "officer_reassigned");
        assert.match(collections.AuditLog.at(-1).details, /OFF-002 to OFF-001/);
    });
    await check("reassign: workload moves from one officer to the other", async () => {
        await call(controller.reassignGrievance, USERS.mgrWater, { body: { grievanceId: G.g1._id, officerId: O.neha._id, remarks: "Balance work" } });
        const { body } = await call(controller.listOfficers, USERS.mgrWater);
        const row = Object.fromEntries(body.officers.map((item) => [item.officerId, item]));
        assert.equal(row["OFF-001"].activeCases, 2);
        assert.equal(row["OFF-002"].activeCases, 0);
        assert.equal(row["OFF-002"].completedCases, 1); // history of completed work is untouched
        assert.equal(body.summary.handlingCases, 2);
    });
    await check("reassign: twice keeps every record (chain of three)", async () => {
        await call(controller.reassignGrievance, USERS.mgrWater, { body: { grievanceId: G.g1._id, officerId: O.neha._id, remarks: "first" } });
        await call(controller.reassignGrievance, USERS.mgrWater, { body: { grievanceId: G.g1._id, officerId: O.meera._id, remarks: "second" } });
        const rows = collections.OfficerAssignment.filter((item) => item.grievanceId === G.g1._id);
        assert.equal(rows.length, 3);
        assert.equal(rows.filter((item) => item.isCurrent).length, 1);
        assert.deepEqual(rows.map((item) => item.remarks).filter(Boolean).sort(), ["first", "second"]);
    });
    await check("reassign: same officer, inactive officer, no current officer, foreign records, closed grievance", async () => {
        const send = (grievanceKey, officerKey, remarks = "reason") =>
            call(controller.reassignGrievance, USERS.mgrWater, { body: { grievanceId: G[grievanceKey]._id, officerId: O[officerKey]._id, remarks } });
        assert.equal((await send("g1", "amit")).status, 400);   // already with Amit
        assert.equal((await send("g1", "priya")).status, 400);  // inactive
        assert.equal((await send("g3", "neha")).status, 409);   // no officer yet
        assert.equal((await send("g7", "neha")).status, 404);   // other department's grievance
        assert.equal((await send("g1", "rahul")).status, 404);  // other department's officer
        assert.equal((await send("g4", "meera")).status, 400);  // resolved
        assert.equal(collections.OfficerAssignment.filter((item) => item.grievanceId === G.g1._id).length, 1); // nothing was written
    });
    await check("reassign: Manager B cannot touch Manager A's grievance (and vice versa)", async () => {
        const result = await call(controller.reassignGrievance, USERS.mgrHealth, { body: { grievanceId: G.g1._id, officerId: O.rahul._id, remarks: "x" } });
        assert.equal(result.status, 404);
        assert.equal(collections.OfficerAssignment.find((item) => item.grievanceId === G.g1._id).officerId, O.amit._id);
    });
    await check("reassign: if saving the new record fails, the old officer is put back", async () => {
        failNextAssignmentCreate = new Error("disk full");
        await assert.rejects(call(controller.reassignGrievance, USERS.mgrWater, { body: { grievanceId: G.g1._id, officerId: O.neha._id, remarks: "x" } }), /disk full/);
        const rows = collections.OfficerAssignment.filter((item) => item.grievanceId === G.g1._id);
        assert.equal(rows.length, 1);
        assert.equal(rows[0].isCurrent, true);
        assert.equal(rows[0].officerId, O.amit._id);
        assert.ok(!("endedAt" in rows[0]) && !("endReason" in rows[0]));
    });
    await check("reassign: a change made by someone else in between -> 409", async () => {
        const real = fakeModels.OfficerAssignment.findOneAndUpdate;
        fakeModels.OfficerAssignment.findOneAndUpdate = async () => null;
        const result = await call(controller.reassignGrievance, USERS.mgrWater, { body: { grievanceId: G.g1._id, officerId: O.neha._id, remarks: "x" } });
        fakeModels.OfficerAssignment.findOneAndUpdate = real;
        assert.equal(result.status, 409);
        assert.equal(collections.OfficerAssignment.filter((item) => item.grievanceId === G.g1._id).length, 1);
    });

    // ----- history -----
    await check("history: shows the full chain, newest first, with officer names and who did it", async () => {
        await call(controller.reassignGrievance, USERS.mgrWater, { body: { grievanceId: G.g1._id, officerId: O.neha._id, remarks: "swap" } });
        const { body } = await call(controller.listAssignmentHistory, USERS.mgrWater, { query: { grievanceId: G.g1._id } });
        assert.equal(body.history.length, 2);
        assert.equal(body.history[0].officer.officerId, "OFF-001");
        assert.equal(body.history[0].isCurrent, true);
        assert.equal(body.history[1].endReason, "reassigned");
        assert.equal(body.history[1].endedBy.name, "Water Manager");
        assert.equal(body.history[0].assignedBy.name, "Water Manager");
    });
    await check("history: per-officer filter and department isolation", async () => {
        const neha = await call(controller.listAssignmentHistory, USERS.mgrWater, { query: { officerId: O.neha._id } });
        assert.ok(neha.body.history.length >= 3 && neha.body.history.every((item) => item.officer.officerId === "OFF-001"));
        const all = await call(controller.listAssignmentHistory, USERS.mgrWater);
        assert.ok(all.body.history.every((item) => item.officer.officerId !== "OFF-004"));
        assert.equal((await call(controller.listAssignmentHistory, USERS.mgrWater, { query: { officerId: O.rahul._id } })).status, 404);
        assert.equal((await call(controller.listAssignmentHistory, USERS.mgrWater, { query: { grievanceId: G.g7._id } })).status, 404);
        assert.equal((await call(controller.listAssignmentHistory, USERS.mgrWater, { query: { officerId: "bad" } })).status, 404);
        const health = await call(controller.listAssignmentHistory, USERS.mgrHealth);
        assert.deepEqual(health.body.history.map((item) => item.officer.officerId), ["OFF-004"]);
    });

    // ----- admin department change hook -----
    await check("admin moves a grievance to another department -> its officer assignment is closed, not deleted", async () => {
        await rules.endCurrentAssignments(G.g1._id, USERS.admin._id, "department_changed");
        const row = collections.OfficerAssignment.find((item) => item.grievanceId === G.g1._id);
        assert.equal(row.isCurrent, false);
        assert.equal(row.endReason, "department_changed");
        assert.equal(row.endedBy, USERS.admin._id);
        assert.ok(row.endedAt instanceof Date);
        const { body } = await call(controller.listOfficers, USERS.mgrWater);
        assert.equal(body.summary.handlingCases, 1);
    });

    console.log(`\n${passed} checks passed${process.exitCode ? " (SOME FAILED)" : ""}`);
})();
