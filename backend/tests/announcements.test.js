// Offline checks (no MongoDB, no network) for the Notifications & Announcements module.
// Run with:  node tests/announcements.test.js
//
// WHAT RUNS FOR REAL: the real routers, auth middleware, controller, date/visibility rules, audit helper labels and the
// REAL Mongoose Announcement schema (every save is validated by it).
// WHAT IS SIMULATED: Express (a recorder) and MongoDB (a small in-memory store that understands only the filter shapes
// this module produces). So these checks prove the module builds the right queries and applies the rules; they do NOT
// prove how a real MongoDB answers them. Run the same scenarios against a database whose name contains "test" before release.
process.env.JWT_SECRET = process.env.JWT_SECRET || "test-secret";

const assert = require("node:assert/strict");
const Module = require("node:module");
const mongoose = require("mongoose");

const oid = () => new mongoose.Types.ObjectId().toString();
const ADMIN = oid(), ADMIN2_INACTIVE = oid(), CITIZEN = oid(), DEPT_WATER = oid(), DEPT_ROADS = oid(), DEPT_OFF = oid();
const MGR_WATER = oid(), MGR_ROADS = oid(), MGR_NONE = oid();
const users = {
    [ADMIN]: { _id: ADMIN, name: "Asha Admin", role: "admin", isActive: true },
    [ADMIN2_INACTIVE]: { _id: ADMIN2_INACTIVE, name: "Old Admin", role: "admin", isActive: false },
    [CITIZEN]: { _id: CITIZEN, name: "Chirag Citizen", role: "citizen", isActive: true },
    [MGR_WATER]: { _id: MGR_WATER, name: "Water Manager", role: "manager", isActive: true, departmentId: DEPT_WATER },
    [MGR_ROADS]: { _id: MGR_ROADS, name: "Roads Manager", role: "manager", isActive: true, departmentId: DEPT_ROADS },
    [MGR_NONE]: { _id: MGR_NONE, name: "Unassigned Manager", role: "manager", isActive: true },
};
const departments = {
    [DEPT_WATER]: { _id: DEPT_WATER, name: "Water Supply Department", isActive: true },
    [DEPT_ROADS]: { _id: DEPT_ROADS, name: "Roads Department", isActive: true },
    [DEPT_OFF]: { _id: DEPT_OFF, name: "Closed Department", isActive: false },
};

// ---------- tiny in-memory MongoDB ----------
const str = (v) => (v && v._id ? String(v._id) : String(v));
const isDate = (v) => v instanceof Date;
const matchOne = (value, cond) => {
    if (cond && typeof cond === "object" && !isDate(cond) && !Array.isArray(cond)) {
        return Object.entries(cond).every(([op, arg]) => {
            switch (op) {
                case "$ne": return str(value) !== str(arg);
                case "$in": return arg.map(String).includes(str(value));
                case "$regex": return new RegExp(arg, cond.$options || "").test(String(value ?? ""));
                case "$options": return true;
                case "$gt": return value != null && value > arg;
                case "$gte": return value != null && value >= arg;
                case "$lt": return value != null && value < arg;
                case "$lte": return value != null && value <= arg;
                default: throw new Error(`fake db: unsupported operator ${op}`);
            }
        });
    }
    return value !== undefined && value !== null && str(value) === str(cond);
};
const matches = (record, filter) => Object.entries(filter || {}).every(([key, cond]) => {
    if (key === "$or") return cond.some((sub) => matches(record, sub));
    if (typeof cond === "object" && cond !== null && !isDate(cond) && "$ne" in cond) {
        return str(record[key]) !== str(cond.$ne) || record[key] === undefined && cond.$ne !== undefined;
    }
    return matchOne(record[key], cond);
});

let announcementStore = [];
let auditStore = [];
let auditEvents = [];
const RealAnnouncement = require("../models/announcement.model");

const makeDoc = (data) => {
    const doc = data;
    Object.defineProperty(doc, "save", { enumerable: false, configurable: true, value: async () => {
        try { await new RealAnnouncement(stripToSchema(doc)).validate(); } catch (error) { throw error; }
        // Write back to the store like a real save does (the document may be a populated copy).
        const row = announcementStore.find((r) => String(r._id) === String(doc._id));
        for (const key of Object.keys(doc)) {
            if (key === "departmentId") { if (doc.departmentId === undefined) delete row.departmentId; else row.departmentId = str(doc.departmentId); }
            else row[key] = doc[key];
        }
        row.updatedAt = new Date();
        return doc;
    } });
    Object.defineProperty(doc, "toObject", { enumerable: false, configurable: true, value: () => ({ ...doc }) });
    return doc;
};
const stripToSchema = (d) => ({ ...d, _id: d._id, departmentId: d.departmentId && d.departmentId._id ? d.departmentId._id : d.departmentId, createdBy: str(d.createdBy), updatedBy: d.updatedBy && str(d.updatedBy) });
const populateRow = (row, paths) => {
    const out = { ...row };
    for (const spec of [].concat(paths)) {
        const path = typeof spec === "string" ? spec : spec.path;
        if (path === "departmentId" && row.departmentId) out.departmentId = departments[str(row.departmentId)] ? { ...departments[str(row.departmentId)] } : row.departmentId;
        if ((path === "createdBy" || path === "updatedBy") && row[path]) out[path] = users[str(row[path])] ? { _id: str(row[path]), name: users[str(row[path])].name } : row[path];
        if (path === "userId" && row.userId) out.userId = users[str(row.userId)] ? { _id: str(row.userId), name: users[str(row.userId)].name } : row.userId;
    }
    return out;
};
const queryOver = (store, filter, { wrap } = {}) => {
    let rows = store.filter((r) => matches(r, filter));
    const state = { paths: [], skip: 0, limit: Infinity };
    const api = {
        populate(paths) { state.paths.push(...[].concat(paths)); return api; },
        select() { return api; },
        sort() { rows = [...rows].sort((a, b) => (b.createdAt - a.createdAt) || 0); return api; },
        skip(n) { state.skip = n; return api; },
        limit(n) { state.limit = n; return api; },
        lean() { state.lean = true; return api; },
        then(resolve, reject) {
            const out = rows.slice(state.skip, state.skip + state.limit).map((r) => {
                const populated = state.paths.length ? populateRow(r, state.paths) : r;
                return wrap && !state.lean ? makeDoc(state.paths.length ? populated : r) : { ...populated };
            });
            return Promise.resolve(out).then(resolve, reject);
        },
    };
    return api;
};
const findOneQuery = (store, filter, wrap) => {
    const base = queryOver(store, filter, { wrap });
    const api = {
        populate(p) { base.populate(p); return api; },
        select() { return api; },
        lean() { base.lean(); return api; },
        then(resolve, reject) { return base.limit(1).then((list) => list[0] || null).then(resolve, reject); },
    };
    return api;
};

let clock = 0;
const fakeModels = {
    User: { findById: (id) => ({ select: async () => (users[id] ? { ...users[id] } : null) }) },
    Department: { findById: (id) => ({ select() { return this; }, lean: async () => (departments[id] ? { ...departments[id] } : null) }) },
    Announcement: {
        countDocuments: async (f) => announcementStore.filter((r) => matches(r, f)).length,
        exists: async (f) => (announcementStore.some((r) => matches(r, f)) ? { _id: "x" } : null),
        find: (f) => queryOver(announcementStore, f, { wrap: true }),
        findOne: (f) => findOneQuery(announcementStore, f, true),
        create: async (data) => {
            const doc = new RealAnnouncement(data);
            await doc.validate();
            const row = { ...data, _id: String(doc._id), status: data.status || "draft", isDeleted: false, createdAt: new Date(Date.now() + (clock += 1)), updatedAt: new Date() };
            announcementStore.push(row);
            return makeDoc(row);
        },
    },
    AuditLog: {
        countDocuments: async (f) => auditStore.filter((r) => matches(r, f)).length,
        find: (f) => queryOver(auditStore, f),
    },
};
// Announcement.find(..).populate().select().lean() inside history must return plain rows: handled by lean().

const realAudit = require("../utils/audit");
const fakes = {
    "../models": fakeModels,
    "../utils/audit": {
        ...realAudit,
        recordAudit: async (req, entry) => {
            auditEvents.push(entry);
            auditStore.push({ _id: oid(), outcome: "success", userId: req.user?._id, createdAt: new Date(Date.now() + (clock += 1)), ...entry, targetId: String(entry.targetId) });
        },
    },
    bcryptjs: {},
    jsonwebtoken: { verify: (token) => { if (token === "bad") { const e = new Error("bad"); e.name = "JsonWebTokenError"; throw e; } return { userId: token, tv: 0 }; } },
};
const routerCalls = { use: [], routes: [] };
fakes.express = { Router: () => ({
    use: (...h) => routerCalls.use.push(h),
    get: (path, ...h) => routerCalls.routes.push({ method: "GET", path, handlers: h }),
    post: (path, ...h) => routerCalls.routes.push({ method: "POST", path, handlers: h }),
    patch: (path, ...h) => routerCalls.routes.push({ method: "PATCH", path, handlers: h }),
    put: (path, ...h) => routerCalls.routes.push({ method: "PUT", path, handlers: h }),
    delete: (path, ...h) => routerCalls.routes.push({ method: "DELETE", path, handlers: h }),
}) };
const realLoad = Module._load;
Module._load = function (request, ...rest) {
    return Object.prototype.hasOwnProperty.call(fakes, request) ? fakes[request] : realLoad.call(this, request, ...rest);
};

require("../routes/admin.routes");
const adminCalls = { use: [...routerCalls.use], routes: [...routerCalls.routes] };
routerCalls.use.length = 0; routerCalls.routes.length = 0;
require("../routes/announcement.routes");
const publicCalls = { use: [...routerCalls.use], routes: [...routerCalls.routes] };
const rules = require("../utils/announcement-rules");

// ---------- helpers ----------
let passed = 0;
const check = async (name, fn) => {
    try { await fn(); passed += 1; console.log(`  ok   ${name}`); }
    catch (e) { console.log(`  FAIL ${name}\n       ${e.stack.split("\n").slice(0, 4).join("\n       ")}`); process.exitCode = 1; }
};
// Sends a pretend request through the REAL router chain (router.use middleware, then the route handlers).
const send = async (calls, method, path, { token, body, query = {} } = {}) => {
    const route = calls.routes.find((r) => r.method === method && new RegExp(`^${r.path.replace(/:\w+/g, "[^/]+")}$`).test(path));
    if (!route) return { status: 404, body: null, reached: false };
    const out = { status: 200, body: null, headers: {} };
    const res = { status(c) { out.status = c; return this; }, json(b) { out.body = b; return this; }, setHeader(k, v) { out.headers[k.toLowerCase()] = v; } };
    const params = {};
    const names = [...route.path.matchAll(/:(\w+)/g)].map((m) => m[1]);
    const m = new RegExp(`^${route.path.replace(/:\w+/g, "([^/]+)")}$`).exec(path);
    names.forEach((n, i) => { params[n] = m[i + 1]; });
    const req = { query, params, body, get: (h) => (h.toLowerCase() === "authorization" && token ? `Bearer ${token}` : undefined), ip: "203.0.113.9" };
    const chain = [...calls.use.flat(), ...route.handlers];
    let reached = false;
    let error = null;
    for (let i = 0; i < chain.length; i += 1) {
        let advanced = false;
        if (i === chain.length - 1) reached = true;
        await chain[i](req, res, (e) => { if (e) error = e; advanced = true; });
        if (error) throw error;
        if (!advanced) break;
        if (i === chain.length - 1) break;
    }
    return { status: out.status, body: out.body, headers: out.headers, reached };
};
const admin = (method, path, opts = {}) => send(adminCalls, method, path, { token: ADMIN, ...opts });
const feed = (token, query) => send(publicCalls, "GET", "/", { token, query });

const day = (offset) => rules.toDateOnly(new Date(Date.now() + offset * 86400000));
const valid = (extra = {}) => ({
    title: "Portal Maintenance Notice", description: "The portal will be unavailable for maintenance on Sunday.",
    audience: "all_citizens", publishDate: day(1), expiryDate: day(3), status: "published", ...extra,
});
const reset = () => { announcementStore = []; auditStore = []; auditEvents = []; };
const titles = (r) => r.body.announcements.map((a) => a.title);

(async () => {
    console.log("Date and visibility rules");
    await check("a calendar day means India time: starts 00:00 IST, ends 23:59:59.999 IST", () => {
        const parts = rules.parseDateOnly("2026-12-05");
        assert.equal(rules.startOfDay(parts).toISOString(), "2026-12-04T18:30:00.000Z");
        assert.equal(rules.endOfDay(parts).toISOString(), "2026-12-05T18:29:59.999Z");
        assert.equal(rules.toDateOnly(rules.startOfDay(parts)), "2026-12-05");
        assert.equal(rules.toDateOnly(rules.endOfDay(parts)), "2026-12-05");
    });
    await check("impossible dates are rejected by the parser", () => {
        for (const t of ["2026-02-30", "2026-13-01", "05-12-2026", "", "2026-1-1", null, 20261205]) assert.equal(rules.parseDateOnly(t), null, String(t));
    });
    await check("state: draft / scheduled / active / expired", () => {
        const a = { status: "published", publishDate: new Date("2026-12-10T00:00:00Z"), expiryDate: new Date("2026-12-20T00:00:00Z") };
        assert.equal(rules.stateOf({ ...a, status: "draft" }, new Date("2026-12-15T00:00:00Z")), "draft");
        assert.equal(rules.stateOf(a, new Date("2026-12-09T00:00:00Z")), "scheduled");
        assert.equal(rules.stateOf(a, new Date("2026-12-15T00:00:00Z")), "active");
        assert.equal(rules.stateOf(a, new Date("2026-12-21T00:00:00Z")), "expired");
    });

    console.log("Access control (real routers + auth middleware)");
    await check("admin can open every management route", async () => {
        for (const [m, p] of [["GET", "/announcements"], ["GET", "/announcements/history"]]) assert.equal((await admin(m, p)).status, 200, p);
    });
    await check("citizen and manager get 403 on every management route", async () => {
        const id = oid();
        for (const token of [CITIZEN, MGR_WATER]) {
            for (const [m, p] of [["GET", "/announcements"], ["GET", "/announcements/history"], ["GET", `/announcements/${id}`], ["POST", "/announcements"], ["PATCH", `/announcements/${id}`], ["DELETE", `/announcements/${id}`]]) {
                const r = await send(adminCalls, m, p, { token, body: valid() });
                assert.equal(r.status, 403, `${token === CITIZEN ? "citizen" : "manager"} ${m} ${p}`);
            }
        }
        assert.equal(announcementStore.length, 0, "nothing was created");
    });
    await check("no token, bad token, unknown user and inactive admin get 401", async () => {
        for (const token of [undefined, "bad", oid(), ADMIN2_INACTIVE]) {
            assert.equal((await send(adminCalls, "POST", "/announcements", { token, body: valid() })).status, 401, String(token));
        }
        assert.equal(announcementStore.length, 0);
    });

    console.log("Create, validation, dates");
    reset();
    await check("admin publishes an announcement for All Citizens (201, audited)", async () => {
        const r = await admin("POST", "/announcements", { body: valid() });
        assert.equal(r.status, 201, JSON.stringify(r.body));
        assert.equal(r.body.announcement.status, "published");
        assert.equal(r.body.announcement.audienceLabel, "All Citizens");
        assert.equal(r.body.announcement.publishDate, day(1));
        assert.equal(r.body.announcement.state, "scheduled");
        assert.equal(r.body.announcement.createdBy.name, "Asha Admin");
        assert.deepEqual(auditEvents.map((e) => e.event), ["announcement_published"]);
        assert.equal(auditEvents[0].targetType, "Announcement");
    });
    await check("required fields are enforced on the server", async () => {
        for (const [field, pattern] of [["title", /title is required/i], ["description", /description is required/i], ["publishDate", /publication date is required/i], ["expiryDate", /expiry date is required/i], ["audience", /target audience/i]]) {
            const body = valid(); delete body[field];
            const r = await admin("POST", "/announcements", { body });
            assert.equal(r.status, 400, field);
            assert.match(r.body.message, pattern, field);
        }
        assert.equal((await admin("POST", "/announcements", { body: valid({ title: "   " }) })).status, 400);
        assert.equal((await admin("POST", "/announcements", { body: [] })).status, 400);
        assert.equal((await admin("POST", "/announcements", {})).status, 400);
    });
    await check("length limits, wrong types and unknown status are rejected", async () => {
        for (const body of [valid({ title: "ab" }), valid({ title: "x".repeat(151) }), valid({ description: "short" }), valid({ description: "x".repeat(3001) }),
            valid({ title: { $gt: "" } }), valid({ title: 123 }), valid({ status: "archived" }), valid({ audience: "everyone" })]) {
            assert.equal((await admin("POST", "/announcements", { body })).status, 400, JSON.stringify(body).slice(0, 60));
        }
    });
    await check("expiry must be later than publication (same day and earlier are rejected)", async () => {
        for (const expiryDate of [day(1), day(0)]) {
            const r = await admin("POST", "/announcements", { body: valid({ publishDate: day(1), expiryDate, title: `T ${expiryDate}` }) });
            assert.equal(r.status, 400); assert.match(r.body.message, /later than the publication date/);
        }
    });
    await check("impossible and badly formatted dates are rejected", async () => {
        for (const publishDate of ["2026-02-30", "tomorrow", "12/05/2026"]) assert.equal((await admin("POST", "/announcements", { body: valid({ publishDate }) })).status, 400, publishDate);
    });
    await check("publishing needs today or later; a past date is refused, a draft may keep it", async () => {
        const past = valid({ publishDate: day(-5), expiryDate: day(2), title: "Past start" });
        const r = await admin("POST", "/announcements", { body: past });
        assert.equal(r.status, 400); assert.match(r.body.message, /cannot be in the past/);
        assert.equal((await admin("POST", "/announcements", { body: { ...past, status: "draft" } })).status, 201);
    });
    await check("publish date today is allowed and goes live at once", async () => {
        const r = await admin("POST", "/announcements", { body: valid({ publishDate: day(0), expiryDate: day(2), title: "Starts today" }) });
        assert.equal(r.status, 201); assert.equal(r.body.announcement.state, "active");
    });
    await check("a double submit (same title, audience, date) gets 409 and no second record", async () => {
        const before = announcementStore.length;
        const r = await admin("POST", "/announcements", { body: valid({ title: "PORTAL maintenance notice" }) });
        assert.equal(r.status, 409); assert.equal(r.body.code, "ANNOUNCEMENT_EXISTS");
        assert.equal(announcementStore.length, before);
    });
    await check("text is stored as plain text: control characters removed, markup kept as text (React escapes it on screen)", async () => {
        const r = await admin("POST", "/announcements", { body: valid({ title: "Notice\u0000 <b>one</b>", description: "Line one\r\nLine two <script>alert(1)</script>\u0007", publishDate: day(2), expiryDate: day(4) }) });
        assert.equal(r.status, 201);
        assert.equal(r.body.announcement.title, "Notice <b>one</b>");
        assert.equal(r.body.announcement.description, "Line one\nLine two <script>alert(1)</script>");
    });
    await check("fields the browser must not control (createdBy, isDeleted, status flags) are ignored", async () => {
        const r = await admin("POST", "/announcements", { body: valid({ title: "Spoof attempt", createdBy: CITIZEN, isDeleted: true, publishedAt: "2001-01-01", publishDate: day(2) }) });
        assert.equal(r.status, 201);
        const row = announcementStore.find((a) => a.title === "Spoof attempt");
        assert.equal(String(row.createdBy), ADMIN); assert.notEqual(row.isDeleted, true);
        assert.ok(new Date(row.publishedAt).getFullYear() >= 2026);
    });

    console.log("Departments");
    await check("Specific Department needs a real, active department", async () => {
        const base = valid({ audience: "department", title: "Water Supply Alert" });
        assert.equal((await admin("POST", "/announcements", { body: base })).status, 400, "no department");
        for (const departmentId of ["not-an-id", oid(), DEPT_OFF, { $ne: null }]) {
            assert.equal((await admin("POST", "/announcements", { body: { ...base, departmentId } })).status, 400, JSON.stringify(departmentId));
        }
        const ok = await admin("POST", "/announcements", { body: { ...base, departmentId: DEPT_WATER } });
        assert.equal(ok.status, 201); assert.equal(ok.body.announcement.audienceLabel, "Water Supply Department");
        assert.equal(ok.body.announcement.department.name, "Water Supply Department");
    });
    await check("All Citizens ignores any department id sent by the browser", async () => {
        const r = await admin("POST", "/announcements", { body: valid({ title: "Citizens only", departmentId: DEPT_WATER, publishDate: day(5), expiryDate: day(6) }) });
        assert.equal(r.status, 201);
        assert.equal(announcementStore.find((a) => a.title === "Citizens only").departmentId, undefined);
    });

    console.log("Drafts, edit, publish, view, delete");
    reset();
    let draftId;
    await check("Save as Draft stores status draft and audits it as a draft", async () => {
        const r = await admin("POST", "/announcements", { body: valid({ status: "draft", title: "Draft notice" }) });
        assert.equal(r.status, 201); assert.equal(r.body.announcement.status, "draft"); assert.equal(r.body.announcement.state, "draft");
        draftId = r.body.announcement.id;
        assert.deepEqual(auditEvents.map((e) => e.event), ["announcement_created"]);
    });
    await check("status defaults to draft when none is sent", async () => {
        const body = valid({ title: "No status sent" }); delete body.status;
        assert.equal((await admin("POST", "/announcements", { body })).body.announcement.status, "draft");
    });
    await check("View returns the full record; unknown or malformed ids give 404", async () => {
        const r = await admin("GET", `/announcements/${draftId}`);
        assert.equal(r.status, 200);
        for (const key of ["title", "description", "audienceLabel", "publishDate", "expiryDate", "status", "state", "createdAt", "updatedAt"]) assert.ok(r.body.announcement[key], key);
        assert.equal((await admin("GET", `/announcements/${oid()}`)).status, 404);
        assert.equal((await admin("GET", "/announcements/not-an-id")).status, 404);
    });
    await check("editing a draft keeps it a draft and validates the date pair", async () => {
        const r = await admin("PATCH", `/announcements/${draftId}`, { body: { title: "Draft notice (edited)" } });
        assert.equal(r.status, 200); assert.equal(r.body.announcement.status, "draft"); assert.equal(r.body.announcement.title, "Draft notice (edited)");
        const bad = await admin("PATCH", `/announcements/${draftId}`, { body: { expiryDate: day(0) } });
        assert.equal(bad.status, 400); assert.match(bad.body.message, /later than the publication date/);
        assert.equal((await admin("PATCH", `/announcements/${draftId}`, { body: {} })).status, 400, "empty edit");
        assert.equal((await admin("PATCH", `/announcements/${draftId}`, { body: { title: "Draft notice (edited)" } })).status, 400, "no change");
    });
    await check("a draft is published only by an explicit status change", async () => {
        const r = await admin("PATCH", `/announcements/${draftId}`, { body: { status: "published" } });
        assert.equal(r.status, 200); assert.equal(r.body.announcement.status, "published");
        assert.ok(r.body.announcement.publishedAt);
        assert.equal(auditEvents.at(-1).event, "announcement_published");
    });
    await check("a published announcement cannot go back to draft; bad status values are refused", async () => {
        assert.equal((await admin("PATCH", `/announcements/${draftId}`, { body: { status: "draft" } })).status, 400);
        assert.equal((await admin("PATCH", `/announcements/${draftId}`, { body: { status: "deleted" } })).status, 400);
    });
    await check("editing a published announcement preserves its status and audits the change", async () => {
        const r = await admin("PATCH", `/announcements/${draftId}`, { body: { description: "Updated description text for citizens." } });
        assert.equal(r.status, 200); assert.equal(r.body.announcement.status, "published");
        assert.equal(auditEvents.at(-1).event, "announcement_updated");
        assert.match(auditEvents.at(-1).details, /changed: description/);
    });
    await check("switching the audience to a department on edit validates the department", async () => {
        assert.equal((await admin("PATCH", `/announcements/${draftId}`, { body: { audience: "department" } })).status, 400);
        const ok = await admin("PATCH", `/announcements/${draftId}`, { body: { audience: "department", departmentId: DEPT_ROADS } });
        assert.equal(ok.status, 200); assert.equal(ok.body.announcement.audienceLabel, "Roads Department");
        const back = await admin("PATCH", `/announcements/${draftId}`, { body: { audience: "all_citizens", departmentId: DEPT_ROADS } });
        assert.equal(back.status, 200); assert.equal(back.body.announcement.departmentId, undefined);
    });
    await check("list shows drafts and published with state, supports status filter, search and pagination", async () => {
        await admin("POST", "/announcements", { body: valid({ title: "Second draft", status: "draft", publishDate: day(7), expiryDate: day(8) }) });
        const all = await admin("GET", "/announcements");
        assert.ok(all.body.announcements.length >= 3);
        assert.equal((await admin("GET", "/announcements", { query: { status: "draft" } })).body.announcements.every((a) => a.state === "draft"), true);
        assert.equal((await admin("GET", "/announcements", { query: { search: "second" } })).body.announcements.length, 1);
        const page = await admin("GET", "/announcements", { query: { limit: "1", page: "2" } });
        assert.equal(page.body.announcements.length, 1); assert.equal(page.body.pagination.page, 2);
        assert.equal((await admin("GET", "/announcements", { query: { status: "bogus" } })).status, 400);
        assert.equal((await admin("GET", "/announcements", { query: { search: { a: 1 } } })).status, 400);
    });
    await check("Delete is a soft delete: hidden from list, view and the public feed, audited, second delete is 404", async () => {
        const id = (await admin("POST", "/announcements", { body: valid({ title: "To be deleted", publishDate: day(0), expiryDate: day(2) }) })).body.announcement.id;
        assert.ok(titles(await feed()).includes("To be deleted"));
        const r = await admin("DELETE", `/announcements/${id}`);
        assert.equal(r.status, 200);
        assert.equal(announcementStore.find((a) => String(a._id) === id).isDeleted, true, "record kept");
        assert.equal((await admin("GET", `/announcements/${id}`)).status, 404);
        assert.equal((await admin("DELETE", `/announcements/${id}`)).status, 404);
        assert.equal((await admin("PATCH", `/announcements/${id}`, { body: { title: "Zombie edit" } })).status, 404);
        assert.ok(!titles(await feed()).includes("To be deleted"));
        assert.equal(auditEvents.at(-1).event, "announcement_deleted");
    });

    console.log("Public visibility");
    reset();
    const mk = async (title, extra) => (await admin("POST", "/announcements", { body: valid({ title, ...extra }) })).body.announcement;
    await mk("Citizens live", { publishDate: day(0), expiryDate: day(3) });
    await mk("Citizens future", { publishDate: day(2), expiryDate: day(5) });
    await mk("Citizens draft", { publishDate: day(0), expiryDate: day(3), status: "draft" });
    await mk("Water only", { audience: "department", departmentId: DEPT_WATER, publishDate: day(0), expiryDate: day(3) });
    await mk("Roads only", { audience: "department", departmentId: DEPT_ROADS, publishDate: day(0), expiryDate: day(3) });
    const expiring = await mk("Citizens expiring", { publishDate: day(0), expiryDate: day(2) });
    await check("anonymous visitors and citizens see only live All Citizens announcements", async () => {
        for (const token of [undefined, CITIZEN]) assert.deepEqual(titles(await feed(token)).sort(), ["Citizens expiring", "Citizens live"]);
    });
    await check("drafts are never visible; future-dated announcements are not visible before their date", async () => {
        const seen = titles(await feed(ADMIN));
        assert.ok(!seen.includes("Citizens draft")); assert.ok(!seen.includes("Citizens future"));
    });
    await check("a manager sees All Citizens plus only their own department", async () => {
        assert.deepEqual(titles(await feed(MGR_WATER)).sort(), ["Citizens expiring", "Citizens live", "Water only"]);
        assert.deepEqual(titles(await feed(MGR_ROADS)).sort(), ["Citizens expiring", "Citizens live", "Roads only"]);
        assert.deepEqual(titles(await feed(MGR_NONE)).sort(), ["Citizens expiring", "Citizens live"]);
    });
    await check("an admin sees every live announcement", async () => {
        assert.deepEqual(titles(await feed(ADMIN)).sort(), ["Citizens expiring", "Citizens live", "Roads only", "Water only"]);
    });
    await check("the department filter ignores query-string tricks", async () => {
        const r = await send(publicCalls, "GET", "/", { token: CITIZEN, query: { departmentId: DEPT_WATER, audience: "department", role: "admin" } });
        assert.deepEqual(titles(r).sort(), ["Citizens expiring", "Citizens live"]);
    });
    await check("an announcement stops being active when its expiry passes (no background job needed)", async () => {
        const row = announcementStore.find((a) => a.title === "Citizens expiring");
        row.expiryDate = new Date(Date.now() - 1000);
        assert.ok(!titles(await feed()).includes("Citizens expiring"));
        const list = await admin("GET", "/announcements", { query: { status: "expired" } });
        assert.deepEqual(list.body.announcements.map((a) => a.title), ["Citizens expiring"]);
        assert.equal(list.body.announcements[0].state, "expired");
        row.expiryDate = new Date(Date.now() + 86400000);
    });
    await check("a scheduled announcement appears once its publication moment arrives", async () => {
        const row = announcementStore.find((a) => a.title === "Citizens future");
        row.publishDate = new Date(Date.now() - 1000);
        assert.ok(titles(await feed()).includes("Citizens future"));
        row.publishDate = rules.startOfDay(rules.parseDateOnly(day(2)));
    });
    await check("the feed refuses an invalid token instead of treating the caller as anonymous", async () => {
        assert.equal((await feed("bad")).status, 401);
    });
    await check("the public feed exposes no author or status internals and is not cached", async () => {
        const r = await feed();
        assert.deepEqual(Object.keys(r.body.announcements[0]).sort(), ["audience", "audienceLabel", "description", "expiryDate", "id", "publishDate", "title"]);
        assert.equal(r.headers["cache-control"], "no-store");
    });

    console.log("Notification History (from the audit trail)");
    await check("history lists real events with date, event, title and audience; newest first", async () => {
        const r = await admin("GET", "/announcements/history");
        assert.equal(r.status, 200);
        assert.equal(r.body.pagination.total, auditStore.length);
        const first = r.body.history[0];
        for (const key of ["date", "eventLabel", "title", "sentTo"]) assert.ok(first[key], key);
        const water = r.body.history.find((h) => h.title === "Water only");
        assert.equal(water.sentTo, "Water Supply Department"); assert.equal(water.eventLabel, "Announcement published");
        const draft = r.body.history.find((h) => h.title === "Citizens draft");
        assert.equal(draft.sentTo, "Draft (not sent)");
    });
    await check("history keeps the entry of a deleted announcement", async () => {
        const id = (await mk("Gone soon", { publishDate: day(0), expiryDate: day(2) })).id;
        await admin("DELETE", `/announcements/${id}`);
        const r = await admin("GET", "/announcements/history");
        const events = r.body.history.filter((h) => h.title === "Gone soon").map((h) => h.event);
        assert.deepEqual(events.sort(), ["announcement_deleted", "announcement_published"]);
    });
    await check("with no events yet, history is an empty list (no invented rows)", async () => {
        reset();
        const r = await admin("GET", "/announcements/history");
        assert.deepEqual(r.body.history, []);
    });

    console.log("Schema and audit wiring");
    await check("the real Mongoose schema rejects a department announcement without a department and bad enums", async () => {
        const base = { title: "Valid title", description: "A valid description.", publishDate: new Date(), expiryDate: new Date(), createdBy: new mongoose.Types.ObjectId() };
        await assert.rejects(new RealAnnouncement({ ...base, audience: "department" }).validate());
        await assert.rejects(new RealAnnouncement({ ...base, audience: "all_citizens", status: "archived" }).validate());
        await new RealAnnouncement({ ...base, audience: "all_citizens" }).validate();
    });
    await check("the announcement audit events are registered, labelled and accepted by the audit schema", () => {
        for (const e of ["announcement_created", "announcement_updated", "announcement_published", "announcement_deleted"]) {
            assert.ok(realAudit.EVENTS.includes(e), e); assert.ok(realAudit.EVENT_LABELS[e], e);
        }
        assert.ok(realAudit.TARGET_TYPES.includes("Announcement"));
    });

    console.log(`\n${passed} checks passed${process.exitCode ? " - SOME FAILED" : ""}`);
})();
