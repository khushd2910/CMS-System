// Admin Department Management: access control, create / edit / status, readable IDs, duplicate handling,
// department head (from linked managers), grievance counts (aggregation) and summary totals.
// Run with:  MONGO_URI=mongodb://127.0.0.1:27017 MONGO_DB_NAME=cms_test JWT_SECRET=test node tests/admin-departments.test.js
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
const { User, Department, Grievance, AuditLog } = require("../models");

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
    await Promise.all([User.init(), Department.init(), Grievance.init(), AuditLog.init()]);
    server = app.listen(0);
    base = `http://127.0.0.1:${server.address().port}`;

    const pw = await bcrypt.hash("Passw0rd!", 4);
    const [water, health] = await Department.create([
        { name: "Jal Shakti", code: "DPT-001", contactEmail: "jal@nic.in" },
        { name: "Health Dept", code: "DPT-002", contactEmail: "health@nic.in" },
    ]);
    const [, mgrWater, mgrWater2, citizen] = await User.create([
        { name: "Admin", email: "admin@t.in", password: pw, role: "admin" },
        { name: "R. Mehta", email: "mehta@t.in", password: pw, role: "manager", departmentId: water._id },
        { name: "Z. Inactive", email: "zin@t.in", password: pw, role: "manager", departmentId: water._id, isActive: false },
        { name: "Citizen", email: "c@t.in", password: pw, role: "citizen" },
    ]);
    const T = { admin: await sign("admin@t.in"), mgr: await sign("mehta@t.in"), citizen: await sign("c@t.in") };

    const mk = (ref, dept, requested) => Grievance.create({
        referenceNumber: ref, title: `G ${ref}`, description: "Test description for counting", category: "Other",
        citizenId: citizen._id, departmentId: dept?._id, requestedDepartmentId: requested?._id, status: dept ? "assigned" : "submitted",
        citizenSnapshot: { name: "Citizen", email: "c@t.in", address: "x" },
    });
    await mk("G1", water); await mk("G2", water); await mk("G3", water);
    await mk("G4", health);
    await mk("G5", null, health); // only REQUESTED health, not assigned: must not be counted

    const list = (q = "") => call("GET", `/api/admin/departments${q}`, T.admin);

    console.log("Access control");
    await check("anonymous cannot list, create or edit departments (admin API)", async () => {
        assert.equal((await call("GET", "/api/admin/departments")).status, 401);
        assert.equal((await call("POST", "/api/departments", null, { name: "X Dept" })).status, 401);
        assert.equal((await call("PATCH", `/api/departments/${water._id}`, null, { name: "Hack" })).status, 401);
    });
    await check("manager and citizen get 403 on every department management API", async () => {
        for (const t of [T.mgr, T.citizen]) {
            assert.equal((await call("GET", "/api/admin/departments", t)).status, 403);
            assert.equal((await call("GET", `/api/admin/departments/${water._id}`, t)).status, 403);
            assert.equal((await call("POST", "/api/departments", t, { name: "Sneaky Dept" })).status, 403);
            assert.equal((await call("PATCH", `/api/departments/${water._id}`, t, { isActive: false })).status, 403);
        }
        assert.equal((await Department.findById(water._id)).isActive, true);
    });

    console.log("Listing, counts, head and summary");
    await check("grievance counts are the assigned departmentId counts (requested-only is not counted)", async () => {
        const { status, body } = await list();
        assert.equal(status, 200);
        const byName = Object.fromEntries(body.departments.map((d) => [d.name, d]));
        assert.equal(byName["Jal Shakti"].grievanceCount, 3);
        assert.equal(byName["Health Dept"].grievanceCount, 1);
    });
    await check("a department with no grievances shows 0", async () => {
        const empty = await Department.create({ name: "Empty Dept" });
        const row = (await list()).body.departments.find((d) => d.name === "Empty Dept");
        assert.equal(row.grievanceCount, 0);
        assert.equal(row.managerCount, 0);
        assert.equal(row.head, "");
        await Department.deleteOne({ _id: empty._id });
    });
    await check("department head comes from the linked ACTIVE manager; all managers are listed", async () => {
        const row = (await list()).body.departments.find((d) => d.name === "Jal Shakti");
        assert.equal(row.head, "R. Mehta");
        assert.equal(row.managerCount, 2);
        assert.deepEqual(row.managers.map((m) => m.name), ["R. Mehta", "Z. Inactive"]);
        assert.equal(row.managers[1].isActive, false);
        assert.equal((await list()).body.departments.find((d) => d.name === "Health Dept").head, "");
    });
    await check("counts follow a reassignment", async () => {
        const g = await Grievance.findOne({ referenceNumber: "G1" });
        g.departmentId = health._id; await g.save();
        const byName = Object.fromEntries((await list()).body.departments.map((d) => [d.name, d.grievanceCount]));
        assert.equal(byName["Jal Shakti"], 2);
        assert.equal(byName["Health Dept"], 2);
        g.departmentId = water._id; await g.save();
    });
    await check("summary counts active AND inactive records from the database, unaffected by search/pagination", async () => {
        await Department.create({ name: "Old PWD", isActive: false });
        const all = (await list()).body.summary;
        assert.deepEqual(all, { totalDepartments: 3, activeDepartments: 2, inactiveDepartments: 1 });
        const searched = await list("?search=Health&limit=1");
        assert.equal(searched.body.departments.length, 1);
        assert.equal(searched.body.summary.totalDepartments, 3);
        assert.equal(searched.body.pagination.total, 1);
    });
    await check("status filter and pagination work", async () => {
        assert.deepEqual((await list("?active=false")).body.departments.map((d) => d.name), ["Old PWD"]);
        const page = await list("?limit=2&page=2");
        assert.equal(page.body.departments.length, 1);
        assert.equal(page.body.pagination.totalPages, 2);
    });
    await check("GET one department returns the same enriched record; bad id gives 404", async () => {
        const { status, body } = await call("GET", `/api/admin/departments/${water._id}`, T.admin);
        assert.equal(status, 200);
        assert.equal(body.department.grievanceCount, 3);
        assert.equal(body.department.code, "DPT-001");
        assert.ok(body.department.createdAt && body.department.updatedAt);
        assert.equal((await call("GET", "/api/admin/departments/not-an-id", T.admin)).status, 404);
        assert.equal((await call("GET", `/api/admin/departments/${new mongoose.Types.ObjectId()}`, T.admin)).status, 404);
    });

    console.log("Register");
    await check("register without a code generates the next readable ID", async () => {
        await Department.create({ name: "Auto Seed", code: "DPT-009" });
        const { status, body } = await call("POST", "/api/departments", T.admin, { name: "Education", description: "Schools", contactEmail: "edu@nic.in" });
        assert.equal(status, 201);
        assert.equal(body.department.code, "DPT-010");
        assert.equal(body.department.isActive, true);
        const again = await call("POST", "/api/departments", T.admin, { name: "Roads" });
        assert.equal(again.body.department.code, "DPT-011");
    });
    await check("concurrent registrations get different IDs and none fails", async () => {
        const results = await Promise.all(["Alpha Dept", "Beta Dept", "Gamma Dept"].map((name) => call("POST", "/api/departments", T.admin, { name })));
        assert.ok(results.every((r) => r.status === 201), JSON.stringify(results.map((r) => r.status)));
        assert.equal(new Set(results.map((r) => r.body.department.code)).size, 3);
    });
    await check("a typed code is kept (upper-cased)", async () => {
        const { status, body } = await call("POST", "/api/departments", T.admin, { name: "Typed Code Dept", code: "tcd-1" });
        assert.equal(status, 201);
        assert.equal(body.department.code, "TCD-1");
    });
    await check("required and format validation", async () => {
        for (const bad of [
            {}, { name: "" }, { name: "   " }, { name: "A" }, { name: "x".repeat(101) },
            { name: "Valid Name", description: "d".repeat(1001) },
            { name: "Valid Name", contactEmail: "not-an-email" },
            { name: "Valid Name", contactNumber: "abc" },
            { name: "Valid Name", code: "!!" },
        ]) {
            assert.equal((await call("POST", "/api/departments", T.admin, bad)).status, 400, JSON.stringify(bad).slice(0, 60));
        }
    });
    await check("contact details are optional (a department may have no email or phone)", async () => {
        assert.equal((await call("POST", "/api/departments", T.admin, { name: "No Contact Dept" })).status, 201);
    });
    await check("duplicate name (any case) or code gives 409 and nothing is created", async () => {
        const before = await Department.countDocuments();
        assert.equal((await call("POST", "/api/departments", T.admin, { name: "jal shakti" })).status, 409);
        assert.equal((await call("POST", "/api/departments", T.admin, { name: "Brand New", code: "DPT-001" })).status, 409);
        assert.equal(await Department.countDocuments(), before);
    });

    console.log("Edit");
    await check("edit changes only the fields sent; others are never blanked", async () => {
        const { status, body } = await call("PATCH", `/api/departments/${water._id}`, T.admin, { description: "Water and sanitation" });
        assert.equal(status, 200);
        assert.equal(body.department.description, "Water and sanitation");
        assert.equal(body.department.name, "Jal Shakti");
        assert.equal(body.department.code, "DPT-001");
        assert.equal(body.department.contactEmail, "jal@nic.in");
        assert.equal(body.department.isActive, true);
    });
    await check("edit refuses an empty name, an empty ID and a duplicate name", async () => {
        assert.equal((await call("PATCH", `/api/departments/${water._id}`, T.admin, { name: " " })).status, 400);
        assert.equal((await call("PATCH", `/api/departments/${water._id}`, T.admin, { code: "" })).status, 400);
        assert.equal((await call("PATCH", `/api/departments/${water._id}`, T.admin, { name: "HEALTH DEPT" })).status, 409);
        assert.equal((await call("PATCH", `/api/departments/${water._id}`, T.admin, {})).status, 400);
        assert.equal((await Department.findById(water._id)).code, "DPT-001");
    });
    await check("saving a department with its own unchanged name is not a duplicate", async () => {
        assert.equal((await call("PATCH", `/api/departments/${water._id}`, T.admin, { name: "Jal Shakti", contactNumber: "+91 79 2325 0000" })).status, 200);
    });
    await check("unknown or malformed id gives 404", async () => {
        assert.equal((await call("PATCH", `/api/departments/${new mongoose.Types.ObjectId()}`, T.admin, { name: "Ghost Dept" })).status, 404);
        assert.equal((await call("PATCH", "/api/departments/zzz", T.admin, { name: "Ghost Dept" })).status, 404);
    });

    console.log("Deactivate / reactivate");
    await check("deactivation keeps the department, its managers and its grievances", async () => {
        const grievancesBefore = await Grievance.countDocuments({ departmentId: water._id });
        const { status, body } = await call("PATCH", `/api/departments/${water._id}`, T.admin, { isActive: false });
        assert.equal(status, 200);
        assert.equal(body.department.isActive, false);
        assert.equal(await Grievance.countDocuments({ departmentId: water._id }), grievancesBefore);
        const mgr = await User.findById(mgrWater._id);
        assert.equal(String(mgr.departmentId), String(water._id));
        assert.equal(mgr.isActive, true);
        assert.equal(String((await User.findById(mgrWater2._id)).departmentId), String(water._id));
        const row = (await list("?active=false")).body.departments.find((d) => d.name === "Jal Shakti");
        assert.equal(row.grievanceCount, 3);
        assert.equal(row.managerCount, 2);
    });
    await check("an inactive department cannot receive new managers (existing rule still holds)", async () => {
        const res = await call("POST", "/api/admin/managers", T.admin, { name: "New M", email: "newm@t.in", password: "Passw0rd!x1", departmentId: String(water._id) });
        assert.ok([400, 404, 409].includes(res.status), `status ${res.status}`);
        assert.equal(await User.countDocuments({ email: "newm@t.in" }), 0);
    });
    await check("reactivation works and the summary follows", async () => {
        assert.equal((await call("PATCH", `/api/departments/${water._id}`, T.admin, { isActive: true })).body.department.isActive, true);
        assert.equal((await list()).body.summary.inactiveDepartments, 1);
    });
    await check("non-boolean status is rejected", async () => {
        assert.equal((await call("PATCH", `/api/departments/${water._id}`, T.admin, { isActive: "false" })).status, 400);
    });
    await check("audit log records create, update, deactivate and activate", async () => {
        const events = (await AuditLog.find({ targetType: "Department" }).lean()).map((e) => e.event);
        for (const e of ["department_created", "department_updated", "department_deactivated", "department_activated"]) {
            assert.ok(events.includes(e), `missing ${e}`);
        }
    });

    console.log("Neighbouring modules unaffected");
    await check("dashboard, public department list and managers list still work", async () => {
        assert.equal((await call("GET", "/api/admin/dashboard", T.admin)).status, 200);
        assert.equal((await call("GET", "/api/departments?active=true")).status, 200);
        assert.equal((await call("GET", "/api/admin/managers", T.admin)).status, 200);
    });

    console.log(`\n${passed} checks passed`);
    server.close();
    await mongoose.disconnect();
})().catch((e) => { console.error(e); process.exit(1); });
