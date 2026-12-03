// Checks the audit-log hardening: append-only protection, secret scrubbing, citizen sign-in events,
// account activation/deactivation events, audit filters, and the admin dashboard's overdue list.
// Run with: MONGO_URI=mongodb://127.0.0.1:27017 MONGO_DB_NAME=cms_test JWT_SECRET=test node tests/audit-hardening.test.js
// It WIPES the database it connects to, so it only runs when MONGO_DB_NAME contains "test".
process.env.JWT_SECRET = process.env.JWT_SECRET || "test-secret";
process.env.MONGO_DB_NAME = process.env.MONGO_DB_NAME || "cms_test";
process.env.MONGO_URI = process.env.MONGO_URI || "mongodb://127.0.0.1:27017";
process.env.NODE_ENV = "test";
process.env.TRUST_PROXY = "1";
delete process.env.SMTP_HOST; // never send real emails from tests
if (!/test/i.test(process.env.MONGO_DB_NAME)) {
    console.error(`Refusing to run: MONGO_DB_NAME "${process.env.MONGO_DB_NAME}" does not contain "test".`);
    process.exit(1);
}

const assert = require("node:assert/strict");
const bcrypt = require("bcryptjs");
const jwt = require("jsonwebtoken");
const mongoose = require("mongoose");
const connectDB = require("../config/db");
const { app } = require("../index");
const { User, Department, Grievance, AuditLog } = require("../models");
const { _createForTests } = require("../utils/captcha");
const { scrubSensitive } = require("../utils/audit");

let server, base, ipSequence = 1;
const call = async (method, path, { body, token, ip } = {}) => {
    const res = await fetch(base + path, {
        method,
        headers: {
            "Content-Type": "application/json",
            ...(ip ? { "X-Forwarded-For": ip } : {}),
            ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: body ? JSON.stringify(body) : undefined,
    });
    return { status: res.status, body: await res.json().catch(() => ({})) };
};
const tokenFor = (user) => jwt.sign({ userId: user._id.toString(), role: user.role, tv: user.tokenVersion || 0 }, process.env.JWT_SECRET, { expiresIn: "1h" });
const citizenLogin = (email, password, ip = `203.0.113.${ipSequence++}`) => {
    const captcha = _createForTests("TEST");
    return call("POST", "/api/auth/login", { body: { identifier: email, password, captchaId: captcha.id, captchaAnswer: "TEST" }, ip });
};

let passed = 0;
const check = async (name, fn) => {
    try { await fn(); passed += 1; console.log(`  ok   ${name}`); }
    catch (e) { console.log(`  FAIL ${name}\n       ${e.message}`); process.exitCode = 1; }
};
const refused = async (fn) => {
    await assert.rejects(Promise.resolve().then(fn), /cannot be modified or deleted/);
};

(async () => {
    await connectDB();
    await mongoose.connection.dropDatabase();
    server = app.listen(0);
    base = `http://127.0.0.1:${server.address().port}`;

    const GOOD = "Passw0rd1!";
    const pw = await bcrypt.hash(GOOD, 4);
    const water = await Department.create({ name: "Water Supply" });
    const admin = await User.create({ name: "Alice Admin", email: "admin@t.in", password: pw, role: "admin" });
    const manager = await User.create({ name: "Mohan Manager", email: "mgr@t.in", password: pw, role: "manager", departmentId: water._id });
    const citizen = await User.create({ name: "Cathy Citizen", email: "cit@t.in", password: pw, role: "citizen", emailVerified: true });
    const sleeper = await User.create({ name: "Dormant Citizen", email: "off@t.in", password: pw, role: "citizen", emailVerified: true, isActive: false });
    const adminToken = tokenFor(admin);

    console.log("Audit log is append-only");
    const sample = await AuditLog.create({ event: "user_created", details: "seed row" });
    await check("updateOne / updateMany / findOneAndUpdate / replaceOne are refused", async () => {
        await refused(() => AuditLog.updateOne({ _id: sample._id }, { $set: { details: "changed" } }));
        await refused(() => AuditLog.updateMany({}, { $set: { details: "changed" } }));
        await refused(() => AuditLog.findOneAndUpdate({ _id: sample._id }, { $set: { details: "changed" } }));
        await refused(() => AuditLog.replaceOne({ _id: sample._id }, { event: "user_created" }));
    });
    await check("deleteOne / deleteMany / findOneAndDelete / document.deleteOne are refused", async () => {
        await refused(() => AuditLog.deleteOne({ _id: sample._id }));
        await refused(() => AuditLog.deleteMany({}));
        await refused(() => AuditLog.findOneAndDelete({ _id: sample._id }));
        await refused(async () => (await AuditLog.findById(sample._id)).deleteOne());
    });
    await check("saving a changed existing document is refused", async () => {
        const doc = await AuditLog.findById(sample._id);
        doc.details = "changed";
        await refused(() => doc.save());
    });
    await check("the record is unchanged after all those attempts", async () => {
        const doc = await AuditLog.findById(sample._id);
        assert.equal(doc.details, "seed row");
    });
    await check("creating a new record still works", async () => {
        const before = await AuditLog.countDocuments();
        await AuditLog.create({ event: "user_updated", details: "new row" });
        assert.equal(await AuditLog.countDocuments(), before + 1);
    });

    console.log("Secrets are scrubbed");
    await check("passwords, tokens, JWTs and long hex strings never reach a log entry", async () => {
        const jwtLike = "eyJhbGciOiJIUzI1NiJ9.eyJ1c2VySWQiOiIxMjMifQ.abcDEF123456";
        const hex = "a".repeat(64);
        const cleaned = scrubSensitive(`password=Hunter2! token: ${hex} bearer ${jwtLike} otp=123456`);
        for (const secret of ["Hunter2!", hex, jwtLike, "123456"]) assert.ok(!cleaned.includes(secret), `${secret} leaked`);
        assert.equal(scrubSensitive("Created manager mgr@t.in"), "Created manager mgr@t.in");
    });

    console.log("Citizen sign-in events");
    await check("a successful citizen sign-in is recorded without the password or token", async () => {
        const res = await citizenLogin("cit@t.in", GOOD);
        assert.equal(res.status, 200);
        const row = await AuditLog.findOne({ event: "citizen_login", outcome: "success" });
        assert.ok(row);
        assert.equal(String(row.userId), String(citizen._id));
        assert.equal(row.role, "citizen");
        const raw = JSON.stringify(row.toObject());
        assert.ok(!raw.includes(GOOD) && !raw.includes(res.body.token));
    });
    await check("a failed citizen sign-in is recorded with a reason and the typed email", async () => {
        const res = await citizenLogin("cit@t.in", "WrongPassw0rd!");
        assert.equal(res.status, 401);
        const row = await AuditLog.findOne({ event: "citizen_login", outcome: "failure", reason: "invalid_credentials" });
        assert.ok(row);
        assert.equal(row.identifier, "cit@t.in");
        assert.ok(!JSON.stringify(row.toObject()).includes("WrongPassw0rd!"));
    });
    await check("a wrong CAPTCHA is recorded", async () => {
        const res = await call("POST", "/api/auth/login", { body: { identifier: "cit@t.in", password: GOOD, captchaId: "nope", captchaAnswer: "x" }, ip: "203.0.113.200" });
        assert.equal(res.status, 400);
        assert.ok(await AuditLog.findOne({ event: "citizen_login", outcome: "failure", reason: "captcha_failed" }));
    });
    await check("a deactivated citizen gets no session and the attempt is recorded", async () => {
        const res = await citizenLogin("off@t.in", GOOD);
        assert.equal(res.status, 401);
        assert.equal(res.body.token, undefined);
        assert.equal(res.body.code, "INVALID_CREDENTIALS");
        assert.ok(await AuditLog.findOne({ event: "citizen_login", outcome: "failure", reason: "account_inactive", userId: sleeper._id }));
    });
    await check("a locked account is recorded once per minute, not once per request", async () => {
        const ip = "203.0.113.250";
        for (let i = 0; i < 5; i += 1) await citizenLogin("cit@t.in", "WrongPassw0rd!", ip);
        for (let i = 0; i < 4; i += 1) assert.equal((await citizenLogin("cit@t.in", GOOD, ip)).status, 429);
        assert.equal(await AuditLog.countDocuments({ event: "citizen_login", outcome: "blocked", ip }), 1);
    });

    console.log("Account activation and deactivation");
    await check("deactivating then activating a manager writes user_status_changed events", async () => {
        let res = await call("PATCH", `/api/admin/managers/${manager._id}`, { token: adminToken, body: { isActive: false } });
        assert.equal(res.status, 200);
        res = await call("PATCH", `/api/admin/managers/${manager._id}`, { token: adminToken, body: { isActive: true } });
        assert.equal(res.status, 200);
        const rows = await AuditLog.find({ event: "user_status_changed", targetId: String(manager._id) }).sort({ createdAt: 1 });
        assert.equal(rows.length, 2);
        assert.match(rows[0].details, /deactivated/);
        assert.match(rows[1].details, /activated/);
        assert.equal(String(rows[0].userId), String(admin._id));
    });
    await check("saving the same status again records no status-change event", async () => {
        const before = await AuditLog.countDocuments({ event: "user_status_changed" });
        const res = await call("PATCH", `/api/admin/users/${citizen._id}`, { token: adminToken, body: { isActive: true } });
        assert.equal(res.status, 200);
        assert.equal(await AuditLog.countDocuments({ event: "user_status_changed" }), before);
    });
    await check("admin-user route also records deactivation", async () => {
        const res = await call("PATCH", `/api/admin/users/${citizen._id}`, { token: adminToken, body: { isActive: false } });
        assert.equal(res.status, 200);
        assert.ok(await AuditLog.findOne({ event: "user_status_changed", targetId: String(citizen._id) }));
    });

    console.log("Audit log search");
    await check("filter by targetType + targetId and by the new event names", async () => {
        const byTarget = await call("GET", `/api/admin/audit-logs?targetType=User&targetId=${manager._id}`, { token: adminToken });
        assert.equal(byTarget.status, 200);
        assert.ok(byTarget.body.logs.length >= 3);
        assert.ok(byTarget.body.logs.every((row) => row.targetId === String(manager._id)));
        const byEvent = await call("GET", "/api/admin/audit-logs?event=citizen_login&outcome=failure", { token: adminToken });
        assert.equal(byEvent.status, 200);
        assert.ok(byEvent.body.logs.length >= 3);
    });
    await check("only admins can read the audit log", async () => {
        assert.equal((await call("GET", "/api/admin/audit-logs", { token: tokenFor(await User.findById(manager._id)) })).status, 403); // re-read: its session version changed above
        assert.equal((await call("GET", "/api/admin/audit-logs", { token: tokenFor(await User.findById(citizen._id)) })).status, 401); // deactivated above
        assert.equal((await call("GET", "/api/admin/audit-logs")).status, 401);
    });
    await check("there is no API route that edits or deletes audit rows", async () => {
        for (const method of ["PATCH", "PUT", "DELETE", "POST"]) {
            const res = await call(method, `/api/admin/audit-logs/${sample._id}`, { token: adminToken, body: {} });
            assert.ok([404, 405].includes(res.status), `${method} gave ${res.status}`);
        }
    });

    console.log("Dashboard overdue list");
    await check("open grievances older than 7 days are listed, newer and finished ones are not", async () => {
        const make = async (referenceNumber, status, ageDays) => {
            const g = await Grievance.create({ referenceNumber, title: "Water leak near school", description: "x".repeat(60), category: "Water Supply", citizenId: citizen._id, status });
            const when = new Date(Date.now() - ageDays * 24 * 3600 * 1000);
            await Grievance.collection.updateOne({ _id: g._id }, { $set: { createdAt: when } });
            return g;
        };
        await make("GRV-TEST-OLD1", "submitted", 10);
        await make("GRV-TEST-OLD2", "in_progress", 8);
        await make("GRV-TEST-NEW1", "submitted", 1);
        await make("GRV-TEST-DONE", "resolved", 30);
        const res = await call("GET", "/api/admin/dashboard", { token: adminToken });
        assert.equal(res.status, 200);
        const refs = res.body.overdueCases.map((item) => item.referenceNumber);
        assert.deepEqual(refs, ["GRV-TEST-OLD1", "GRV-TEST-OLD2"]); // oldest first
        assert.equal(res.body.stats.overdueGrievances, 2);
    });

    console.log(`\n${passed} checks passed`);
    server.close();
    await mongoose.disconnect();
})().catch((error) => { console.error(error); process.exit(1); });
