// Officer Management (staff directory): access control, create / list / filter / edit / status, unique IDs and emails,
// department validation, summary totals, audit trail, and proof that users / managers / grievances are untouched.
// Run with:  MONGO_URI=mongodb://127.0.0.1:27017 MONGO_DB_NAME=cms_test JWT_SECRET=test node tests/officers.test.js
// The test wipes its database, so it refuses to run unless the database name contains "test".
process.env.JWT_SECRET = process.env.JWT_SECRET || "test-secret";
process.env.MONGO_DB_NAME = process.env.MONGO_DB_NAME || "cms_test";
process.env.MONGO_URI = process.env.MONGO_URI || "mongodb://127.0.0.1:27017";
delete process.env.SMTP_HOST;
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
const { User, Department, Grievance, Officer, Counter, AuditLog } = require("../models");

let server, base;
const call = async (method, path, token, body) => {
    const res = await fetch(base + path, {
        method,
        headers: { ...(token ? { Authorization: `Bearer ${token}` } : {}), ...(body ? { "Content-Type": "application/json" } : {}) },
        body: body ? JSON.stringify(body) : undefined,
    });
    return { status: res.status, body: await res.json().catch(() => ({})) };
};
const sign = async (email) => {
    const user = await User.findOne({ email });
    return jwt.sign({ userId: user._id.toString(), role: user.role }, process.env.JWT_SECRET, { expiresIn: "1h" });
};

let passed = 0;
const check = async (name, fn) => {
    try { await fn(); passed++; console.log(`  ok   ${name}`); }
    catch (e) { console.log(`  FAIL ${name}\n       ${e.message}`); process.exitCode = 1; }
};

(async () => {
    await connectDB();
    await mongoose.connection.dropDatabase();
    await Promise.all([User.init(), Department.init(), Grievance.init(), Officer.init(), AuditLog.init()]);
    server = app.listen(0);
    base = `http://127.0.0.1:${server.address().port}`;

    const pw = await bcrypt.hash("Passw0rd!", 4);
    const [water, health, closed] = await Department.create([
        { name: "Water Supply", code: "DPT-001" },
        { name: "Health Dept", code: "DPT-002" },
        { name: "Closed Dept", code: "DPT-003", isActive: false },
    ]);
    await User.create([
        { name: "Admin", email: "admin@t.in", password: pw, role: "admin" },
        { name: "Mgr", email: "mgr@t.in", password: pw, role: "manager", departmentId: water._id },
        { name: "Citizen", email: "c@t.in", password: pw, role: "citizen" },
    ]);
    const T = { admin: await sign("admin@t.in"), mgr: await sign("mgr@t.in"), citizen: await sign("c@t.in") };
    const grievance = await Grievance.create({
        referenceNumber: "GRV-TEST-1", title: "Leak", description: "x".repeat(60), category: "water",
        citizenId: (await User.findOne({ email: "c@t.in" }))._id, departmentId: water._id, status: "assigned",
    });
    const before = {
        users: await User.countDocuments(), depts: await Department.countDocuments(),
        grievances: await Grievance.countDocuments(), grievanceDoc: JSON.stringify(await Grievance.findById(grievance._id).lean()),
    };

    const valid = (over = {}) => ({
        name: "Neha Sharma", email: "neha@nic.in", contactNumber: "+91 98765 43210",
        departmentId: String(water._id), designation: "Deputy Director", ...over,
    });

    console.log("Access control");
    await check("no token -> 401 on every officer route", async () => {
        for (const [m, p] of [["GET", "/api/admin/officers"], ["POST", "/api/admin/officers"], ["GET", "/api/admin/officers/summary"]]) {
            assert.equal((await call(m, p)).status, 401, `${m} ${p}`);
        }
    });
    await check("manager and citizen -> 403 (cannot read or write)", async () => {
        for (const t of [T.mgr, T.citizen]) {
            assert.equal((await call("GET", "/api/admin/officers", t)).status, 403);
            assert.equal((await call("POST", "/api/admin/officers", t, valid())).status, 403);
            assert.equal((await call("PATCH", "/api/admin/officers/abc", t, { name: "X" })).status, 403);
        }
        assert.equal(await Officer.countDocuments(), 0);
    });
    await check("officers are not exposed through citizen / manager / public department APIs", async () => {
        const created = await call("POST", "/api/admin/officers", T.admin, valid({ email: "hidden@nic.in" }));
        assert.equal(created.status, 201);
        const text = JSON.stringify([
            (await call("GET", "/api/departments", T.mgr)).body,
            (await call("GET", "/api/grievances", T.mgr)).body,
            (await call("GET", "/api/grievances", T.citizen)).body,
        ]);
        assert.ok(!text.includes("OFF-") && !text.includes("hidden@nic.in"));
        await Officer.deleteMany({}); await Counter.deleteMany({});
    });

    console.log("Create");
    await check("admin creates an officer: readable ID, defaults to active, no password field", async () => {
        const r = await call("POST", "/api/admin/officers", T.admin, valid());
        assert.equal(r.status, 201);
        assert.equal(r.body.officer.officerId, "OFF-001");
        assert.equal(r.body.officer.status, "active");
        assert.equal(r.body.officer.departmentId.name, "Water Supply");
        const raw = await Officer.findById(r.body.officer.id).lean();
        assert.ok(!("password" in raw) && !("role" in raw));
    });
    await check("IDs are sequential and unique (10 created at the same moment)", async () => {
        const results = await Promise.all(Array.from({ length: 10 }, (_, i) =>
            call("POST", "/api/admin/officers", T.admin, valid({ name: `Officer ${i}`, email: `o${i}@nic.in`, departmentId: String(health._id) }))));
        assert.ok(results.every((r) => r.status === 201), JSON.stringify(results.map((r) => r.status)));
        const ids = (await Officer.find().lean()).map((o) => o.officerId);
        assert.equal(new Set(ids).size, 11);
        assert.ok(ids.includes("OFF-011"));
    });
    await check("duplicate email rejected (case-insensitive) -> 409", async () => {
        const r = await call("POST", "/api/admin/officers", T.admin, valid({ email: "NEHA@nic.in" }));
        assert.equal(r.status, 409);
        assert.equal(r.body.code, "EMAIL_EXISTS");
    });
    await check("validation: required fields, formats, lengths, status", async () => {
        for (const bad of [
            { name: "" }, { name: "A" }, { name: "x".repeat(101) }, { email: "nope" }, { email: undefined },
            { contactNumber: "abc" }, { designation: "" }, { designation: "d".repeat(101) },
            { departmentId: undefined }, { departmentId: "not-an-id" }, { status: "retired" },
            { name: 123 }, { email: { $gt: "" } },
        ]) {
            const r = await call("POST", "/api/admin/officers", T.admin, valid({ email: "v@nic.in", ...bad }));
            assert.equal(r.status, 400, JSON.stringify(bad));
        }
        assert.equal(await Officer.countDocuments({ email: "v@nic.in" }), 0);
    });
    await check("department must exist and be active", async () => {
        assert.equal((await call("POST", "/api/admin/officers", T.admin, valid({ email: "d1@nic.in", departmentId: String(closed._id) }))).status, 400);
        assert.equal((await call("POST", "/api/admin/officers", T.admin, valid({ email: "d2@nic.in", departmentId: String(new mongoose.Types.ObjectId()) }))).status, 400);
    });
    await check("contact number is optional", async () => {
        const r = await call("POST", "/api/admin/officers", T.admin, valid({ email: "nocontact@nic.in", contactNumber: undefined, status: "inactive" }));
        assert.equal(r.status, 201);
        assert.equal(r.body.officer.status, "inactive");
    });

    console.log("List, search, filters, pagination, summary");
    await check("summary counts come from the database", async () => {
        const total = await Officer.countDocuments(), active = await Officer.countDocuments({ status: "active" });
        const r = await call("GET", "/api/admin/officers", T.admin);
        assert.deepEqual(r.body.summary, { total, active, inactive: total - active });
        assert.deepEqual((await call("GET", "/api/admin/officers/summary", T.admin)).body.summary, r.body.summary);
        assert.equal(r.body.summary.total, 12);
        assert.equal(r.body.summary.inactive, 1);
    });
    await check("search by Officer ID, name and email", async () => {
        assert.equal((await call("GET", "/api/admin/officers?search=off-003", T.admin)).body.officers[0].officerId, "OFF-003");
        { const r = await call("GET", "/api/admin/officers?search=neha", T.admin); assert.equal(r.body.officers.length, 2, JSON.stringify(r.body.officers.map((o) => o.email))); }
        { const r = await call("GET", "/api/admin/officers?search=o7@nic", T.admin); assert.equal(r.body.officers.length, 1, JSON.stringify(r.body.officers.map((o) => o.email))); }
        assert.equal((await call("GET", "/api/admin/officers?search=neha@nic", T.admin)).body.officers.length, 1);
        assert.equal((await call("GET", "/api/admin/officers?search=zzzz", T.admin)).body.officers.length, 0);
    });
    await check("regex characters in search are treated as text", async () => {
        const r = await call("GET", "/api/admin/officers?search=.*", T.admin);
        assert.equal(r.status, 200);
        assert.equal(r.body.officers.length, 0);
    });
    await check("department + status + search filters combine", async () => {
        const dept = await call("GET", `/api/admin/officers?departmentId=${health._id}`, T.admin);
        assert.equal(dept.body.pagination.total, 10);
        assert.ok(dept.body.officers.every((o) => o.departmentId.name === "Health Dept"));
        const inactive = await call("GET", `/api/admin/officers?status=inactive&departmentId=${water._id}`, T.admin);
        assert.equal(inactive.body.pagination.total, 1);
        const none = await call("GET", `/api/admin/officers?status=inactive&departmentId=${health._id}`, T.admin);
        assert.equal(none.body.pagination.total, 0);
        const all = await call("GET", `/api/admin/officers?status=active&departmentId=${health._id}&search=Officer 3`, T.admin);
        assert.equal(all.body.pagination.total, 1);
        // Summary cards stay whole-directory even when the list is filtered.
        assert.equal(all.body.summary.total, 12);
    });
    await check("invalid filters -> 400", async () => {
        assert.equal((await call("GET", "/api/admin/officers?status=bad", T.admin)).status, 400);
        assert.equal((await call("GET", "/api/admin/officers?departmentId=bad", T.admin)).status, 400);
        assert.equal((await call("GET", `/api/admin/officers?search=${"a".repeat(101)}`, T.admin)).status, 400);
    });
    await check("pagination and natural ID order", async () => {
        const p1 = await call("GET", "/api/admin/officers?limit=5&page=1", T.admin);
        const p3 = await call("GET", "/api/admin/officers?limit=5&page=3", T.admin);
        assert.deepEqual(p1.body.officers.map((o) => o.officerId), ["OFF-001", "OFF-002", "OFF-003", "OFF-004", "OFF-005"]);
        assert.equal(p1.body.pagination.totalPages, 3);
        assert.equal(p3.body.officers.length, 2);
    });

    console.log("View, edit, status");
    await check("view one officer; bad / unknown id -> 404", async () => {
        const o = await Officer.findOne({ officerId: "OFF-001" });
        const r = await call("GET", `/api/admin/officers/${o._id}`, T.admin);
        assert.equal(r.status, 200);
        assert.equal(r.body.officer.email, "neha@nic.in");
        assert.ok(r.body.officer.createdAt && r.body.officer.updatedAt);
        assert.equal((await call("GET", "/api/admin/officers/not-an-id", T.admin)).status, 404);
        assert.equal((await call("GET", `/api/admin/officers/${new mongoose.Types.ObjectId()}`, T.admin)).status, 404);
    });
    await check("edit updates fields; officerId cannot change; empty body -> 400", async () => {
        const o = await Officer.findOne({ officerId: "OFF-001" });
        const r = await call("PATCH", `/api/admin/officers/${o._id}`, T.admin,
            { name: "Neha S. Sharma", designation: "Director", departmentId: String(health._id), officerId: "OFF-999", contactNumber: "" });
        assert.equal(r.status, 200);
        assert.equal(r.body.officer.officerId, "OFF-001");
        assert.equal(r.body.officer.name, "Neha S. Sharma");
        assert.equal(r.body.officer.departmentId.name, "Health Dept");
        assert.equal(r.body.officer.contactNumber, "");
        assert.equal((await call("PATCH", `/api/admin/officers/${o._id}`, T.admin, {})).status, 400);
        assert.equal((await call("PATCH", `/api/admin/officers/${o._id}`, T.admin, { officerId: "OFF-999" })).status, 400);
    });
    await check("edit rejects duplicate email, bad values, inactive new department; own email is fine", async () => {
        const o = await Officer.findOne({ officerId: "OFF-001" });
        assert.equal((await call("PATCH", `/api/admin/officers/${o._id}`, T.admin, { email: "o1@nic.in" })).status, 409);
        assert.equal((await call("PATCH", `/api/admin/officers/${o._id}`, T.admin, { email: "bad" })).status, 400);
        assert.equal((await call("PATCH", `/api/admin/officers/${o._id}`, T.admin, { status: "x" })).status, 400);
        assert.equal((await call("PATCH", `/api/admin/officers/${o._id}`, T.admin, { departmentId: String(closed._id) })).status, 400);
        assert.equal((await call("PATCH", `/api/admin/officers/${o._id}`, T.admin, { email: "NEHA@nic.in" })).status, 200);
    });
    await check("officer in a later-deactivated department can still be edited (department unchanged)", async () => {
        const o = await Officer.findOne({ officerId: "OFF-001" });
        await Department.updateOne({ _id: health._id }, { isActive: false });
        const r = await call("PATCH", `/api/admin/officers/${o._id}`, T.admin, { designation: "Senior Director", departmentId: String(health._id) });
        assert.equal(r.status, 200);
        assert.equal(r.body.officer.departmentId.isActive, false);
        await Department.updateOne({ _id: health._id }, { isActive: true });
    });
    await check("deactivate / reactivate keeps the record and changes nothing else", async () => {
        const o = await Officer.findOne({ officerId: "OFF-002" });
        const off = await call("PATCH", `/api/admin/officers/${o._id}/status`, T.admin, { status: "inactive" });
        assert.equal(off.status, 200);
        assert.equal(off.body.officer.status, "inactive");
        assert.equal(off.body.officer.name, o.name);
        assert.equal((await call("GET", "/api/admin/officers/summary", T.admin)).body.summary.inactive, 2);
        const on = await call("PATCH", `/api/admin/officers/${o._id}/status`, T.admin, { status: "active" });
        assert.equal(on.body.officer.status, "active");
        assert.equal((await call("PATCH", `/api/admin/officers/${o._id}/status`, T.admin, { status: "deleted" })).status, 400);
        assert.equal(await Officer.countDocuments({ officerId: "OFF-002" }), 1);
    });

    console.log("Audit trail and protection of the existing CMS");
    await check("create / update / status changes are written to the audit log (field names only)", async () => {
        const events = (await AuditLog.find({ targetType: "Officer" }).lean()).map((l) => l.event);
        for (const e of ["officer_created", "officer_updated", "officer_status_changed"]) assert.ok(events.includes(e), e);
        const text = JSON.stringify(await AuditLog.find({ targetType: "Officer" }).lean());
        assert.ok(!text.includes("Senior Director") && !text.includes("98765"));
        const logs = await call("GET", "/api/admin/audit-logs?targetType=Officer", T.admin);
        assert.equal(logs.status, 200);
        assert.ok(JSON.stringify(logs.body).includes("officer_created"));
    });
    await check("no officer role / login: role enum unchanged, officer email cannot sign in", async () => {
        assert.deepEqual(User.schema.path("role").enumValues, ["citizen", "admin", "manager"]);
        const r = await call("POST", "/api/auth/login", null, { email: "neha@nic.in", password: "Passw0rd!" });
        assert.ok([400, 401, 403].includes(r.status));
    });
    await check("users, departments, grievances and the department-assignment API are untouched", async () => {
        assert.equal(await User.countDocuments(), before.users);
        assert.equal(await Department.countDocuments(), before.depts);
        assert.equal(await Grievance.countDocuments(), before.grievances);
        assert.equal(JSON.stringify(await Grievance.findById(grievance._id).lean()), before.grievanceDoc);
        const mgrList = await call("GET", "/api/admin/managers", T.admin);
        assert.equal(mgrList.status, 200);
        assert.equal(mgrList.body.managers.length, 1);
        const a = await call("PATCH", `/api/grievances/${grievance._id}/assign-department`, T.admin, { departmentId: String(health._id), remarks: "Moved" });
        assert.equal(a.status, 200, JSON.stringify(a.body));
        assert.equal(String((await Grievance.findById(grievance._id)).departmentId), String(health._id));
    });

    console.log(`\n${passed} checks passed${process.exitCode ? ", some FAILED" : ""}`);
    await mongoose.connection.dropDatabase();
    server.close();
    await mongoose.disconnect();
})().catch((e) => { console.error(e); process.exit(1); });
