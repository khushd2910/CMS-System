// Race / limit checks for the citizen actions (edit, withdraw, reopen, feedback) and the staff status change.
// No database: Grievance is replaced by a tiny in-memory store whose findOneAndUpdate applies the SAME filter the
// controllers send, so a filter that would let a stale write through shows up as a failure here.
process.env.JWT_SECRET = process.env.JWT_SECRET || "test-secret";
process.env.NODE_ENV = "test";
delete process.env.SMTP_HOST;

const assert = require("node:assert/strict");
const models = require("../models");
const { REOPEN_LIMITS, getReopenBlock } = require("../utils/grievance-rules");

// ---- minimal Mongo-style matching (only the operators the controllers use) --------------------------------------
const getPath = (doc, path) => path.split(".").reduce((value, key) => (value == null ? undefined : value[key]), doc);
const same = (a, b) => (a instanceof Date || b instanceof Date ? new Date(a).getTime() === new Date(b).getTime() : String(a) === String(b));
const cmp = (value, op, expected) => {
    if (op === "$gte") return value != null && value >= expected;
    if (op === "$gt") return value != null && value > expected;
    if (op === "$in") return expected.some((item) => (item === null ? value == null : same(value, item)));
    if (op === "$not") return !matches(value, expected);
    if (op === "$ne") return !same(value, expected);
    throw new Error(`test matcher does not support ${op}`);
};
function matches(value, condition) {
    if (condition === null) return value == null; // null matches a missing field, like MongoDB
    if (condition && typeof condition === "object" && !(condition instanceof Date) && Object.keys(condition).every((k) => k.startsWith("$"))) {
        return Object.entries(condition).every(([op, expected]) => cmp(value, op, expected));
    }
    return value !== undefined && same(value, condition);
}
const matchesFilter = (doc, filter) => Object.entries(filter).every(([path, condition]) => matches(getPath(doc, path), condition));
const setPath = (doc, path, value) => {
    const keys = path.split(".");
    const last = keys.pop();
    const target = keys.reduce((node, key) => (node[key] ??= {}), doc);
    target[last] = value;
};
const applyUpdate = (doc, update) => {
    for (const [path, value] of Object.entries(update.$set || {})) setPath(doc, path, value);
    for (const [path, by] of Object.entries(update.$inc || {})) setPath(doc, path, (getPath(doc, path) || 0) + by);
    for (const path of Object.keys(update.$unset || {})) setPath(doc, path, undefined);
};

// ---- the fake collection -----------------------------------------------------------------------------------------
let store;
let beforeWrite = null; // runs once just before the next findOneAndUpdate (simulates another request winning the race)
const thenable = (promise) => Object.assign(promise, { select: () => promise, populate: () => promise });
models.Grievance.findById = (id) => thenable(Promise.resolve(String(store._id) === String(id) ? structuredClone(store) : null));
models.Grievance.findOneAndUpdate = (filter, update) => thenable((async () => {
    if (beforeWrite) { const hook = beforeWrite; beforeWrite = null; hook(); }
    if (!matchesFilter(store, filter)) return null;
    applyUpdate(store, update);
    return structuredClone(store);
})());
const history = [];
const notifications = [];
models.StatusHistory.create = async (row) => { history.push(row); return row; };
models.Notification.create = async (row) => { notifications.push(row); return row; };
models.Notification.insertMany = async (rows) => { notifications.push(...rows); return rows; };
models.User.find = () => thenable(Promise.resolve([{ _id: "507f1f77bcf86cd799439099" }]));
models.AuditLog.create = async (row) => row;

const citizen = { _id: "507f1f77bcf86cd799439011", role: "citizen", name: "Citizen" };
const manager = { _id: "507f1f77bcf86cd799439022", role: "manager", name: "Manager", departmentId: "507f1f77bcf86cd799439033" };
const { editGrievance, withdrawGrievance, reopenGrievance, submitFeedback } = require("../controller/citizen-actions.controller");
const { updateGrievanceStatus } = require("../controller/grievance.controller");

const fresh = (fields = {}) => {
    store = {
        _id: "507f1f77bcf86cd799439055", referenceNumber: "GRV-20260101-ABC123", citizenId: citizen._id,
        title: "Broken street light", description: "x".repeat(80), status: "submitted", departmentId: manager.departmentId, ...fields,
    };
    history.length = 0; notifications.length = 0; beforeWrite = null;
};
const call = async (handler, body, user = citizen) => {
    const result = { status: 200, body: null };
    const res = {
        status(code) { result.status = code; return this; },
        json(payload) { result.body = payload; return this; },
        set() { return this; }, setHeader() { return this; },
    };
    await handler({ body, params: { id: store._id }, query: {}, user, ip: "127.0.0.1", headers: {}, get: () => "" }, res, (error) => { throw error; });
    return result;
};

let passed = 0;
const check = async (name, fn) => {
    try { await fn(); passed += 1; console.log(`  ok   ${name}`); }
    catch (error) { console.log(`  FAIL ${name}\n       ${error.message}`); process.exitCode = 1; }
};

(async () => {
    // ---- race: citizen action vs staff status change -------------------------------------------------------------
    await check("withdraw loses to a status change that landed first (409, nothing overwritten)", async () => {
        fresh();
        beforeWrite = () => { store.status = "assigned"; };
        const r = await call(withdrawGrievance, { reason: "no longer needed" });
        assert.equal(r.status, 409);
        assert.equal(store.status, "assigned");
        assert.equal(store.withdrawnAt, undefined);
        assert.equal(history.length, 0);
    });
    await check("withdraw works when nothing changed", async () => {
        fresh();
        const r = await call(withdrawGrievance, {});
        assert.equal(r.status, 200);
        assert.equal(store.status, "closed");
        assert.ok(store.withdrawnAt);
        assert.equal(history[0].oldStatus, "submitted");
    });
    await check("edit loses to a status change that landed first", async () => {
        fresh();
        beforeWrite = () => { store.status = "under_review"; };
        const r = await call(editGrievance, { title: "A new title for it" });
        assert.equal(r.status, 409);
        assert.equal(store.title, "Broken street light");
    });
    await check("edit works while still submitted", async () => {
        fresh();
        const r = await call(editGrievance, { title: "A new title for it" });
        assert.equal(r.status, 200);
        assert.equal(store.title, "A new title for it");
    });
    await check("staff status change loses to a citizen withdrawal that landed first", async () => {
        fresh({ status: "submitted" });
        beforeWrite = () => { store.status = "closed"; store.withdrawnAt = new Date(); };
        const admin = { _id: "507f1f77bcf86cd799439077", role: "admin" };
        const r = await call(updateGrievanceStatus, { status: "under_review" }, admin);
        assert.equal(r.status, 409);
        assert.equal(store.status, "closed");
    });
    await check("staff status change still works when nothing raced it", async () => {
        fresh({ status: "assigned" });
        models.Grievance.findById = (id) => thenable(Promise.resolve(String(store._id) === String(id) ? Object.assign(structuredClone(store), { citizenId: { _id: citizen._id, name: "C", email: "c@x.test" } }) : null));
        const r = await call(updateGrievanceStatus, { status: "in_progress" }, manager);
        assert.equal(r.status, 200);
        assert.equal(store.status, "in_progress");
        models.Grievance.findById = (id) => thenable(Promise.resolve(String(store._id) === String(id) ? structuredClone(store) : null));
    });

    // ---- duplicate feedback ---------------------------------------------------------------------------------------
    await check("two feedback submissions in a row: only the first is stored", async () => {
        fresh({ status: "resolved" });
        const [a, b] = [await call(submitFeedback, { rating: 5, comment: "great" }), await call(submitFeedback, { rating: 1, comment: "bad" })];
        assert.equal(a.status, 200);
        assert.equal(b.status, 409);
        assert.equal(store.feedback.rating, 5);
        assert.equal(history.filter((h) => h.action === "feedback_given").length, 1);
    });
    await check("two feedback requests that both passed the pre-check: the filter lets only one write", async () => {
        fresh({ status: "resolved" });
        // The second request already read "no feedback yet"; the first one lands before its write.
        beforeWrite = () => { store.feedback = { rating: 4, submittedAt: new Date() }; };
        const r = await call(submitFeedback, { rating: 2 });
        assert.equal(r.status, 409);
        assert.equal(store.feedback.rating, 4);
        assert.equal(history.length, 0);
    });
    await check("feedback is refused after a staff change reopened the grievance mid-request", async () => {
        fresh({ status: "resolved" });
        beforeWrite = () => { store.status = "in_progress"; };
        const r = await call(submitFeedback, { rating: 3 });
        assert.equal(r.status, 409);
        assert.equal(store.feedback, undefined);
    });

    // ---- reopen: count cap, cooldown, feedback cleared --------------------------------------------------------------
    await check("reopen clears the old feedback and resolvedAt, and counts it", async () => {
        fresh({ status: "resolved", resolvedAt: new Date(), feedback: { rating: 2, comment: "meh", submittedAt: new Date() } });
        const r = await call(reopenGrievance, { reason: "The pothole is back again" });
        assert.equal(r.status, 200);
        assert.equal(store.status, "in_progress");
        assert.equal(store.feedback, undefined);
        assert.equal(store.resolvedAt, undefined);
        assert.equal(store.reopenCount, 1);
        assert.ok(store.lastReopenedAt);
        assert.equal(history[0].action, "reopened");
    });
    await check("after re-resolving, the citizen can rate again", async () => {
        store.status = "resolved"; store.lastReopenedAt = new Date(Date.now() - 2 * REOPEN_LIMITS.cooldownMs);
        const r = await call(submitFeedback, { rating: 4 });
        assert.equal(r.status, 200);
        assert.equal(store.feedback.rating, 4);
    });
    await check("cooldown: a second reopen right after the first is refused", async () => {
        fresh({ status: "resolved", reopenCount: 1, lastReopenedAt: new Date(Date.now() - 60 * 60 * 1000) });
        const r = await call(reopenGrievance, { reason: "Still not fixed at all" });
        assert.equal(r.status, 409);
        assert.equal(r.body.code, "REOPEN_COOLDOWN");
        assert.ok(r.body.retryAfterSeconds > 0);
        assert.equal(store.status, "resolved");
    });
    await check("after the cooldown the citizen can reopen again", async () => {
        fresh({ status: "resolved", reopenCount: 1, lastReopenedAt: new Date(Date.now() - 25 * 60 * 60 * 1000) });
        const r = await call(reopenGrievance, { reason: "Still not fixed at all" });
        assert.equal(r.status, 200);
        assert.equal(store.reopenCount, 2);
    });
    await check("cap: no reopen once the limit is reached", async () => {
        fresh({ status: "resolved", reopenCount: REOPEN_LIMITS.maxReopens, lastReopenedAt: new Date(Date.now() - 30 * 24 * 60 * 60 * 1000) });
        const r = await call(reopenGrievance, { reason: "Still not fixed at all" });
        assert.equal(r.status, 409);
        assert.equal(r.body.code, "REOPEN_LIMIT_REACHED");
        assert.equal(store.status, "resolved");
    });
    await check("the filter itself enforces the cap (another reopen landed after the pre-check)", async () => {
        fresh({ status: "resolved", reopenCount: REOPEN_LIMITS.maxReopens - 1 });
        beforeWrite = () => { store.reopenCount = REOPEN_LIMITS.maxReopens; };
        const r = await call(reopenGrievance, { reason: "Still not fixed at all" });
        assert.equal(r.status, 409);
        assert.equal(store.reopenCount, REOPEN_LIMITS.maxReopens);
        assert.equal(store.status, "resolved");
    });
    await check("a legacy grievance with no counter fields can be reopened", async () => {
        fresh({ status: "resolved" });
        const r = await call(reopenGrievance, { reason: "Still not fixed at all" });
        assert.equal(r.status, 200);
        assert.equal(store.reopenCount, 1);
    });
    await check("getReopenBlock is pure and correct", () => {
        assert.equal(getReopenBlock({}), null);
        assert.equal(getReopenBlock({ reopenCount: REOPEN_LIMITS.maxReopens }).code, "REOPEN_LIMIT_REACHED");
        assert.equal(getReopenBlock({ lastReopenedAt: new Date() }).code, "REOPEN_COOLDOWN");
    });

    console.log(`citizen action races and reopen limits: ${passed} checks passed`);
})().catch((error) => { console.error(error); process.exit(1); });
