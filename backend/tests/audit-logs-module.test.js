// Offline checks (no MongoDB, no network) for the Admin Activity Logs API.
// Run with:  node tests/audit-logs-module.test.js
//
// HOW IT WORKS - and what it does NOT prove:
//  * The REAL router file, auth middleware, controller, filter builder and CSV code run.
//  * Express is replaced by a tiny recorder and MongoDB by an in-memory fake that understands only the filter
//    shapes this module produces ($regex, $in, $gte/$lte, $or, equality). So these checks prove the module builds
//    the right filter and handles the results correctly; they do NOT prove how a real MongoDB answers it.
//  * The same scenarios against a real database belong in a test database whose name contains "test".
process.env.JWT_SECRET = process.env.JWT_SECRET || "test-secret";

const assert = require("node:assert/strict");
const Module = require("node:module");

// ---------- in-memory fake database ----------
const ADMIN_ID = "64b0000000000000000000a1";
const MGR_ID = "64b0000000000000000000a2";
const CIT_ID = "64b0000000000000000000a3";
const G1 = "64b0000000000000000000b1";
const users = {
    [ADMIN_ID]: { _id: ADMIN_ID, name: "Asha Admin", email: "asha@nic.in", role: "admin", isActive: true },
    [MGR_ID]: { _id: MGR_ID, name: "Mehul Manager", email: "mehul@nic.in", role: "manager", isActive: true },
    [CIT_ID]: { _id: CIT_ID, name: "Chirag Citizen", email: "chirag@example.com", role: "citizen", isActive: true },
    "64b0000000000000000000a4": { _id: "64b0000000000000000000a4", name: "Gone", email: "gone@nic.in", role: "admin", isActive: false },
};
const at = (iso) => new Date(iso);
let seq = 0;
const row = (o) => ({ _id: `64b00000000000000000${String(++seq).padStart(4, "0")}`, outcome: "success", ip: "203.0.113.7", userAgent: "Test Browser", ...o });
let auditRows = [
    row({ event: "staff_login", outcome: "failure", reason: "invalid_credentials", role: "admin", identifier: "asha@nic.in", createdAt: at("2026-11-10T08:00:00Z") }),
    row({ event: "staff_login", outcome: "success", role: "admin", identifier: "asha@nic.in", userId: ADMIN_ID, createdAt: at("2026-11-10T08:01:00Z") }),
    row({ event: "grievance_assigned", role: "admin", userId: ADMIN_ID, targetType: "Grievance", targetId: G1, details: "GRV-1: unassigned -> Water", createdAt: at("2026-11-12T11:20:00Z") }),
    row({ event: "grievance_status_changed", role: "manager", userId: MGR_ID, targetType: "Grievance", targetId: G1, details: "GRV-1: assigned -> in_progress", createdAt: at("2026-11-12T16:15:00Z") }),
    row({ event: "citizen_login", outcome: "failure", reason: "captcha_failed", role: "citizen", identifier: "=HYPERLINK(\"http://evil\")", createdAt: at("2026-11-13T09:00:00Z") }),
    row({ event: "citizen_login", outcome: "blocked", reason: "locked_ip_account", role: "citizen", identifier: "chirag@example.com", createdAt: at("2026-11-14T09:00:00Z") }),
    row({ event: "department_created", role: "admin", userId: ADMIN_ID, targetType: "Department", targetId: "64b0000000000000000000c1", details: "Created, with \"quotes\"; password: Hunter2!", createdAt: at("2026-11-20T10:00:00Z") }),
];

const getPath = (object, path) => path.split(".").reduce((value, key) => (value == null ? undefined : value[key]), object);
const matches = (record, filter) => Object.entries(filter).every(([key, condition]) => {
    if (key === "$or") return condition.some((sub) => matches(record, sub));
    const value = getPath(record, key);
    if (condition && typeof condition === "object" && !(condition instanceof Date)) {
        if ("$regex" in condition) return new RegExp(condition.$regex, condition.$options || "").test(String(value ?? ""));
        if ("$in" in condition) return condition.$in.map(String).includes(String(value));
        if ("$gte" in condition || "$lte" in condition) {
            if (!value) return false;
            return (!condition.$gte || value >= condition.$gte) && (!condition.$lte || value <= condition.$lte);
        }
    }
    return String(value) === String(condition);
});
const queryOver = (data, filter) => {
    let result = data.filter((record) => matches(record, filter || {}));
    const state = { populate: false, skip: 0, limit: Infinity, selectOnly: null };
    const api = {
        populate() { state.populate = true; return api; },
        select(fields) { state.selectOnly = fields; return api; },
        sort() { result = [...result].sort((a, b) => b.createdAt - a.createdAt); return api; },
        skip(n) { state.skip = n; return api; },
        limit(n) { state.limit = n; return api; },
        lean() { return api; },
        then(resolve, reject) {
            let out = result.slice(state.skip, state.skip + state.limit).map((record) => ({ ...record }));
            if (state.populate) out = out.map((record) => ({ ...record, userId: record.userId ? users[record.userId] : record.userId }));
            return Promise.resolve(out).then(resolve, reject);
        },
    };
    return api;
};
let lastAuditFilter = null;
const exportAudits = [];
const fakeModels = {
    AuditLog: {
        countDocuments: async (filter) => { lastAuditFilter = filter; return auditRows.filter((record) => matches(record, filter || {})).length; },
        find: (filter) => { lastAuditFilter = filter; return queryOver(auditRows, filter); },
        findById: (id) => queryOver(auditRows, { _id: id }).then((list) => list[0] || null) && {
            populate() { return this; }, lean() { return this; },
            then(resolve, reject) { return queryOver(auditRows, { _id: id }).populate().then((list) => list[0] || null).then(resolve, reject); },
        },
    },
    Grievance: { find: () => ({ select() { return this; }, lean() { return Promise.resolve([{ _id: G1, referenceNumber: "GRV-20261112-AB12CD" }]); } }) },
    User: {
        find: (filter) => queryOver(Object.values(users), filter),
        findById: (id) => ({ select: async () => users[id] || null }),
    },
};

const realAudit = require("../utils/audit");
const fakes = {
    "../models": fakeModels,
    "../utils/audit": { ...realAudit, recordAudit: async (req, entry) => { exportAudits.push(entry); } },
    bcryptjs: {}, // only needed by other admin routes, never called here
    jsonwebtoken: { verify: (token) => { if (token === "bad") { const e = new Error("bad"); e.name = "JsonWebTokenError"; throw e; } return { userId: token, tv: 0 }; } },
};

// Express stand-in: records router.use / router.get registrations.
const routerCalls = { use: [], routes: [] };
fakes.express = { Router: () => ({
    use: (...handlers) => routerCalls.use.push(handlers),
    get: (path, ...handlers) => routerCalls.routes.push({ method: "GET", path, handlers }),
    post: (path, ...handlers) => routerCalls.routes.push({ method: "POST", path, handlers }),
    patch: (path, ...handlers) => routerCalls.routes.push({ method: "PATCH", path, handlers }),
    put: (path, ...handlers) => routerCalls.routes.push({ method: "PUT", path, handlers }),
    delete: (path, ...handlers) => routerCalls.routes.push({ method: "DELETE", path, handlers }),
}) };
const realLoad = Module._load;
Module._load = function (request, ...rest) {
    return Object.prototype.hasOwnProperty.call(fakes, request) ? fakes[request] : realLoad.call(this, request, ...rest);
};

require("../routes/admin.routes");
const { buildAuditFilter } = require("../utils/audit-query");
const controller = require("../controller/audit-log.controller");

// ---------- helpers ----------
let passed = 0;
const check = async (name, fn) => {
    try { await fn(); passed += 1; console.log(`  ok   ${name}`); }
    catch (e) { console.log(`  FAIL ${name}\n       ${e.stack.split("\n").slice(0, 3).join("\n       ")}`); process.exitCode = 1; }
};
const respond = () => {
    const out = { status: 200, body: null, headers: {}, text: null };
    const res = {
        status(c) { out.status = c; return this; },
        json(b) { out.body = b; return this; },
        send(t) { out.text = t; return this; },
        setHeader(k, v) { out.headers[k.toLowerCase()] = v; },
    };
    return { out, res };
};
const call = async (handler, query = {}, params = {}) => {
    const { out, res } = respond();
    let error = null;
    await handler({ query, params, user: users[ADMIN_ID], get: () => "Test Browser", ip: "203.0.113.9" }, res, (e) => { error = e; });
    assert.equal(error, null, error && error.message);
    return out;
};
// Sends a pretend request through the REAL router middleware chain: router.use(...) first, then the route.
const matchRoute = (path) => routerCalls.routes.find((r) => r.method === "GET" && new RegExp(`^${r.path.replace(/:\w+/g, "[^/]+")}$`).test(path));
const request = async (method, path, token) => {
    const route = routerCalls.routes.find((r) => r.method === method && new RegExp(`^${r.path.replace(/:\w+/g, "[^/]+")}$`).test(path));
    if (!route) return { status: 404, reached: false };
    const { out, res } = respond();
    const params = {};
    const names = [...route.path.matchAll(/:(\w+)/g)].map((m) => m[1]);
    const m = new RegExp(`^${route.path.replace(/:\w+/g, "([^/]+)")}$`).exec(path);
    names.forEach((n, i) => { params[n] = m[i + 1]; });
    const req = { query: {}, params, get: (h) => (h.toLowerCase() === "authorization" && token ? `Bearer ${token}` : undefined), ip: "203.0.113.9" };
    const chain = [...routerCalls.use.flat(), ...route.handlers];
    let reached = false;
    for (let i = 0; i < chain.length; i += 1) {
        let advanced = false;
        const last = i === chain.length - 1;
        if (last) reached = true;
        await chain[i](req, res, () => { advanced = true; });
        if (!advanced) break;
        if (last) break;
    }
    return { status: out.status, reached: reached && out.status === 200 };
};

(async () => {
    console.log("Access control (real router + auth middleware, simulated requests)");
    const auditPaths = ["/audit-logs", "/audit-logs/summary", "/audit-logs/export", `/audit-logs/${auditRows[0]._id}`];
    await check("admin may open every Activity Logs route", async () => {
        for (const path of auditPaths) assert.equal((await request("GET", path, ADMIN_ID)).status, 200, path);
    });
    await check("citizen and manager are refused (403) on every route", async () => {
        for (const path of auditPaths) {
            assert.equal((await request("GET", path, CIT_ID)).status, 403, `citizen ${path}`);
            assert.equal((await request("GET", path, MGR_ID)).status, 403, `manager ${path}`);
        }
    });
    await check("no token, bad token, unknown user and inactive account are refused (401)", async () => {
        for (const token of [undefined, "bad", "64b0000000000000000000ff", "64b0000000000000000000a4"]) {
            for (const path of auditPaths) assert.equal((await request("GET", path, token)).status, 401, `${token} ${path}`);
        }
    });
    await check("the router offers NO way to edit or delete audit records", () => {
        const auditRoutes = routerCalls.routes.filter((r) => r.path.startsWith("/audit-logs"));
        assert.equal(auditRoutes.length, 4);
        assert.ok(auditRoutes.every((r) => r.method === "GET"));
        for (const method of ["POST", "PATCH", "PUT", "DELETE"]) {
            assert.equal(routerCalls.routes.some((r) => r.method === method && r.path.startsWith("/audit-logs")), false, method);
        }
        const exportRoute = auditRoutes.find((r) => r.path === "/audit-logs/export");
        assert.equal(exportRoute.handlers.length, 2, "export has a rate limiter in front of it");
    });
    await check("sending PATCH / DELETE to an audit URL reaches nothing", async () => {
        assert.equal((await request("DELETE", `/audit-logs/${auditRows[0]._id}`, ADMIN_ID)).status, 404);
        assert.equal((await request("PATCH", `/audit-logs/${auditRows[0]._id}`, ADMIN_ID)).status, 404);
    });

    console.log("Filter validation");
    const bad = async (query, pattern) => {
        const { error } = await buildAuditFilter(query, { User: fakeModels.User });
        assert.ok(error, `expected an error for ${JSON.stringify(query)}`);
        if (pattern) assert.match(error, pattern);
    };
    await check("unknown event / outcome / role are refused", async () => {
        await bad({ event: "drop_database" }, /event/);
        await bad({ outcome: "maybe" }, /outcome/);
        await bad({ role: "officer" }, /role/);
    });
    await check("malformed ids, target values and operator objects are refused", async () => {
        await bad({ userId: "not-an-id" });
        await bad({ userId: { $ne: "x" } });
        await bad({ targetType: "Grievance; drop" });
        await bad({ targetId: "a b" });
        await bad({ event: ["staff_login", "citizen_login"] });
        await bad({ search: { $regex: ".*" } });
        await bad({ search: "x".repeat(101) });
    });
    await check("invalid dates, impossible days and reversed ranges are refused", async () => {
        await bad({ from: "yesterday" }, /from/);
        await bad({ to: "2026-02-31" }, /to/);
        await bad({ from: "2026-11-20", to: "2026-11-10" }, /later/);
        await bad({ from: "2026-11-01", tzOffset: "9999" }, /offset/);
        await bad({ from: "2026-11-01", tzOffset: "abc" }, /offset/);
    });
    await check("through the API a bad filter answers 400 and never reaches the database", async () => {
        lastAuditFilter = "untouched";
        const out = await call(controller.listAuditLogs, { role: "officer" });
        assert.equal(out.status, 400);
        assert.equal(lastAuditFilter, "untouched");
    });
    await check("empty values are ignored", async () => {
        const { filter } = await buildAuditFilter({ event: "", outcome: "", search: "  ", from: "" });
        assert.deepEqual(filter, {});
    });
    await check("search text is escaped (no regex injection)", async () => {
        const { filter } = await buildAuditFilter({ search: ".*(a+)+$" });
        assert.equal(new RegExp(filter.$or[0].identifier.$regex).test("anything at all"), false);
        assert.equal(new RegExp(filter.$or[0].identifier.$regex).test("x.*(a+)+$y"), true);
    });

    console.log("Time zones (dates mean the viewer's own days)");
    await check("India (offset -330): 12 Nov covers 11 Nov 18:30 UTC to 12 Nov 18:29:59.999 UTC", async () => {
        const { filter } = await buildAuditFilter({ from: "2026-11-12", to: "2026-11-12", tzOffset: "-330" });
        assert.equal(filter.createdAt.$gte.toISOString(), "2026-11-11T18:30:00.000Z");
        assert.equal(filter.createdAt.$lte.toISOString(), "2026-11-12T18:29:59.999Z");
    });
    await check("without tzOffset the day is a UTC day (as before)", async () => {
        const { filter } = await buildAuditFilter({ from: "2026-11-12", to: "2026-11-12" });
        assert.equal(filter.createdAt.$gte.toISOString(), "2026-11-12T00:00:00.000Z");
        assert.equal(filter.createdAt.$lte.toISOString(), "2026-11-12T23:59:59.999Z");
    });

    console.log("List, search, filters together, pagination");
    const list = async (query) => (await call(controller.listAuditLogs, query)).body;
    await check("returns the same shape as before plus readable labels", async () => {
        const body = await list({});
        assert.equal(body.pagination.total, auditRows.length);
        const first = body.logs[0];
        assert.equal(first.event, "department_created");
        assert.equal(first.eventLabel, "Department created");
        for (const key of ["outcome", "ip", "createdAt", "targetType"]) assert.ok(key in first, key);
        assert.equal("__v" in first, false);
    });
    await check("newest first", async () => {
        const dates = (await list({})).logs.map((l) => l.createdAt.getTime());
        assert.deepEqual(dates, [...dates].sort((a, b) => b - a));
    });
    await check("search finds a typed identifier", async () => {
        const body = await list({ search: "chirag@example" });
        assert.equal(body.pagination.total, 1);
        assert.equal(body.logs[0].reasonLabel, "Locked ip account");
    });
    await check("search also finds records stored by user id (by the user's name or e-mail)", async () => {
        const byName = await list({ search: "mehul" });
        assert.deepEqual(byName.logs.map((l) => l.event), ["grievance_status_changed"]);
        const byEmail = await list({ search: "ASHA@NIC" });
        assert.equal(byEmail.pagination.total, 4, "2 sign-in rows by identifier/user + assignment + department");
    });
    await check("role + outcome + event + target type + dates work together", async () => {
        assert.equal((await list({ role: "admin", outcome: "failure" })).pagination.total, 1);
        assert.equal((await list({ role: "citizen", outcome: "failure", event: "citizen_login" })).pagination.total, 1);
        assert.equal((await list({ role: "admin", targetType: "Grievance" })).pagination.total, 1);
        assert.equal((await list({ targetType: "Grievance", from: "2026-11-12", to: "2026-11-12" })).pagination.total, 2);
        assert.equal((await list({ role: "admin", targetType: "Grievance", from: "2026-11-13" })).pagination.total, 0);
        assert.equal((await list({ search: "asha", outcome: "success", from: "2026-11-11", to: "2026-11-30" })).pagination.total, 2);
    });
    await check("date range uses the viewer's time zone: 12 Nov 21:00 IST event shows on 12 Nov, not 13 Nov", async () => {
        auditRows.push(row({ event: "user_updated", role: "admin", userId: ADMIN_ID, createdAt: at("2026-11-12T15:30:00Z") })); // 21:00 IST
        const india = await list({ from: "2026-11-12", to: "2026-11-12", tzOffset: "-330", event: "user_updated" });
        assert.equal(india.pagination.total, 1);
        const next = await list({ from: "2026-11-13", to: "2026-11-13", tzOffset: "-330", event: "user_updated" });
        assert.equal(next.pagination.total, 0);
        auditRows = auditRows.filter((r) => r.event !== "user_updated");
    });
    await check("pagination: pages, totals and no overlap", async () => {
        const page1 = await list({ limit: 3, page: 1 });
        const page2 = await list({ limit: 3, page: 2 });
        const page3 = await list({ limit: 3, page: 3 });
        assert.equal(page1.pagination.total, 7);
        assert.equal(page1.pagination.totalPages, 3);
        assert.deepEqual([page1, page2, page3].map((p) => p.logs.length), [3, 3, 1]);
        const ids = [...page1.logs, ...page2.logs, ...page3.logs].map((l) => String(l._id));
        assert.equal(new Set(ids).size, 7);
    });
    await check("grievance rows show the reference number; other rows do not", async () => {
        const body = await list({ targetType: "Grievance" });
        assert.ok(body.logs.every((l) => l.targetLabel === "GRV-20261112-AB12CD"));
        assert.equal((await list({ targetType: "Department" })).logs[0].targetLabel, undefined);
    });
    await check("secrets in stored text are masked on the way out", async () => {
        const body = await list({ event: "department_created" });
        assert.doesNotMatch(body.logs[0].details, /Hunter2/);
        assert.match(body.logs[0].details, /password=\[removed\]/);
    });

    console.log("Summary (dashboard numbers)");
    await check("counts come from the records", async () => {
        const now = Date.now();
        auditRows.push(row({ event: "staff_login", outcome: "success", createdAt: new Date(now - 3600 * 1000) }));
        const body = (await call(controller.getAuditLogSummary)).body;
        assert.equal(body.total, 8);
        assert.equal(body.successful, 5);
        assert.equal(body.failed, 2);
        assert.equal(body.blocked, 1);
        assert.equal(body.recent, 1, "only the row made one hour ago is inside the 24-hour window");
        assert.equal(body.recentWindowHours, 24);
        assert.equal(body.total, body.successful + body.failed + body.blocked);
        auditRows.pop();
    });
    await check("it also supplies the filter lists (labels for every event, no raw guessing)", async () => {
        const { filters } = (await call(controller.getAuditLogSummary)).body;
        assert.equal(filters.events.length, realAudit.EVENTS.length);
        assert.ok(filters.events.every((e) => e.label && e.label !== e.value));
        assert.deepEqual(filters.roles, ["citizen", "manager", "admin"]);
        assert.ok(filters.targetTypes.includes("Grievance"));
    });

    console.log("One record");
    await check("returns the full record with the user's name and e-mail", async () => {
        const target = auditRows.find((r) => r.event === "grievance_assigned");
        const body = (await call(controller.getAuditLog, {}, { id: target._id })).body;
        assert.equal(body.log.userId.email, "asha@nic.in");
        assert.equal(body.log.targetLabel, "GRV-20261112-AB12CD");
        assert.equal(body.log.ip, "203.0.113.7");
        assert.equal(body.log.eventLabel, "Grievance assigned to department");
    });
    await check("invalid id -> 400, unknown id -> 404", async () => {
        assert.equal((await call(controller.getAuditLog, {}, { id: "nope" })).status, 400);
        assert.equal((await call(controller.getAuditLog, {}, { id: "64b0000000000000000fffff" })).status, 404);
    });

    console.log("CSV export");
    const parseCsv = (text) => {
        const rows = []; let cell = ""; let line = []; let quoted = false;
        for (let i = 0; i < text.length; i += 1) {
            const c = text[i];
            if (quoted) { if (c === '"' && text[i + 1] === '"') { cell += '"'; i += 1; } else if (c === '"') quoted = false; else cell += c; }
            else if (c === '"') quoted = true;
            else if (c === ",") { line.push(cell); cell = ""; }
            else if (c === "\r") { /* skip */ }
            else if (c === "\n") { line.push(cell); rows.push(line); line = []; cell = ""; }
            else cell += c;
        }
        return rows;
    };
    await check("contains exactly the filtered records, with a header, UTF-8 BOM and download headers", async () => {
        exportAudits.length = 0;
        const out = await call(controller.exportAuditLogsCsv, { role: "citizen", outcome: "failure" });
        assert.equal(out.status, 200);
        assert.match(out.headers["content-type"], /^text\/csv/);
        assert.match(out.headers["content-disposition"], /^attachment; filename="activity-logs-\d{4}-\d{2}-\d{2}\.csv"$/);
        assert.equal(out.headers["x-export-row-count"], "1");
        assert.equal(out.headers["x-export-truncated"], "false");
        assert.ok(out.text.startsWith("\uFEFF"));
        const table = parseCsv(out.text.slice(1));
        assert.equal(table.length, 2);
        assert.deepEqual(table[0].slice(0, 5), ["Date and time (UTC)", "User identifier", "User name", "Role", "Activity"]);
        assert.equal(table[1][3], "citizen");
        assert.equal(table[1][4], "Citizen sign-in");
        assert.equal(table[1][9], "failure");
        assert.equal(table[1][10], "Captcha failed");
    });
    await check("an unfiltered export has one line per record plus the header", async () => {
        const out = await call(controller.exportAuditLogsCsv, {});
        assert.equal(parseCsv(out.text.slice(1)).length, auditRows.length + 1);
    });
    await check("export uses the same time-zone rule as the list", async () => {
        const out = await call(controller.exportAuditLogsCsv, { from: "2026-11-12", to: "2026-11-12", tzOffset: "-330" });
        assert.equal(parseCsv(out.text.slice(1)).length, 1 + 2);
    });
    await check("spreadsheet formulas typed by strangers are neutralised; quotes and commas are kept intact", async () => {
        const out = await call(controller.exportAuditLogsCsv, {});
        const table = parseCsv(out.text.slice(1));
        const formulaRow = table.find((r) => r[5] === "citizen_login" && r[9] === "failure");
        assert.equal(formulaRow[1].startsWith("'="), true);
        const deptRow = table.find((r) => r[5] === "department_created");
        assert.match(deptRow[11], /^Created, with "quotes"; password=\[removed\]$/);
        assert.doesNotMatch(out.text, /Hunter2/);
    });
    await check("the export is itself recorded (filter names only, never values)", async () => {
        exportAudits.length = 0;
        await call(controller.exportAuditLogsCsv, { search: "chirag", role: "citizen" });
        assert.equal(exportAudits.length, 1);
        const entry = exportAudits[0];
        assert.equal(entry.event, "audit_log_exported");
        assert.match(entry.details, /Exported 1 activity log row\(s\); filters: search, role/);
        assert.doesNotMatch(entry.details, /chirag/);
    });
    await check("bad filters give 400 and export nothing", async () => {
        exportAudits.length = 0;
        const out = await call(controller.exportAuditLogsCsv, { outcome: "zzz" });
        assert.equal(out.status, 400);
        assert.equal(out.text, null);
        assert.equal(exportAudits.length, 0);
    });
    await check("an export larger than the limit is cut and says so", async () => {
        const saved = auditRows;
        auditRows = Array.from({ length: controller.MAX_EXPORT_ROWS + 5 }, (_, i) => row({ event: "staff_login", createdAt: new Date(1e12 + i) }));
        const out = await call(controller.exportAuditLogsCsv, {});
        auditRows = saved;
        assert.equal(out.headers["x-export-truncated"], "true");
        assert.equal(out.headers["x-export-row-count"], String(controller.MAX_EXPORT_ROWS));
    });
    await check("csvCell edge cases", () => {
        assert.equal(controller.csvCell("a,b"), '"a,b"');
        assert.equal(controller.csvCell('say "hi"'), '"say ""hi"""');
        assert.equal(controller.csvCell("line1\nline2"), '"line1\nline2"');
        assert.equal(controller.csvCell("@SUM(A1)"), "'@SUM(A1)");
        assert.equal(controller.csvCell("-1+2"), "'-1+2");
        assert.equal(controller.csvCell(undefined), "");
        assert.equal(controller.csvCell("plain"), "plain");
    });

    console.log(`\n${passed} checks passed`);
})();
