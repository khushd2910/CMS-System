// End-to-end check of Department Manager > Escalation Management against a REAL MongoDB.
// Run with:  MONGO_URI=mongodb://127.0.0.1:27017 MONGO_DB_NAME=cms_escalation_test JWT_SECRET=test node tests/manager-escalations.test.js
// The database is dropped at the start and the end, so the script refuses to run unless its name contains "test".
process.env.JWT_SECRET = process.env.JWT_SECRET || "test-secret";
process.env.MONGO_DB_NAME = process.env.MONGO_DB_NAME || "cms_escalation_test";
process.env.MONGO_URI = process.env.MONGO_URI || "mongodb://127.0.0.1:27017";
delete process.env.SMTP_HOST; // never send real emails from tests
if (!/test/i.test(process.env.MONGO_DB_NAME)) {
    console.error(`Refusing to run: MONGO_DB_NAME "${process.env.MONGO_DB_NAME}" does not contain "test".`);
    process.exit(1);
}

const assert = require("node:assert/strict");
const jwt = require("jsonwebtoken");
const mongoose = require("mongoose");
const connectDB = require("../config/db");
const emailService = require("../utils/email");
emailService.sendGrievanceStatusEmail = async () => ({ accepted: [] });
const { app } = require("../index");
const { User, Department, Grievance, StatusHistory, Notification, AuditLog, Officer, OfficerAssignment, Escalation } = require("../models");

let server, base;
const call = async (method, path, token, body) => {
    const res = await fetch(base + path, {
        method,
        headers: { "Content-Type": "application/json", ...(token ? { Authorization: `Bearer ${token}` } : {}) },
        body: body ? JSON.stringify(body) : undefined,
    });
    return { status: res.status, body: await res.json().catch(() => ({})) };
};
const tokenFor = (user) => jwt.sign({ userId: String(user._id), role: user.role, tv: 0 }, process.env.JWT_SECRET, { expiresIn: "1h" });

let passed = 0;
const check = async (name, fn) => {
    try { await fn(); passed++; console.log(`  ok   ${name}`); }
    catch (e) { console.log(`  FAIL ${name}\n       ${e.message}`); process.exitCode = 1; }
};

(async () => {
    await connectDB();
    await mongoose.connection.dropDatabase();
    await Promise.all([Escalation.init(), OfficerAssignment.init()]);
    server = app.listen(0);
    base = `http://127.0.0.1:${server.address().port}`;

    const [water, roads] = await Department.create([{ name: "Water Supply" }, { name: "Public Works" }]);
    const pw = "x-not-used";
    const [admin, mw, mr, citizen] = await User.create([
        { name: "Admin", email: "admin@t.in", password: pw, role: "admin" },
        { name: "Mgr Water", email: "mw@t.in", password: pw, role: "manager", departmentId: water._id },
        { name: "Mgr Roads", email: "mr@t.in", password: pw, role: "manager", departmentId: roads._id },
        { name: "Citizen A", email: "a@t.in", password: pw, role: "citizen" },
    ]);
    await User.collection.insertOne({ name: "Orphan", email: "orphan@t.in", password: pw, role: "manager", createdAt: new Date(), updatedAt: new Date() });
    const orphan = await User.findOne({ email: "orphan@t.in" });
    const T = { admin: tokenFor(admin), mw: tokenFor(mw), mr: tokenFor(mr), citizen: tokenFor(citizen), orphan: tokenFor(orphan) };

    let n = 0;
    const mk = (extra) => Grievance.create({
        referenceNumber: `GRV-TEST-${++n}`, title: `Grievance ${n}`, description: "A description that is long enough to be valid",
        category: "Water Supply", citizenId: citizen._id, departmentId: water._id, status: "assigned", priority: "medium", ...extra,
    });
    const gA = await mk({ title: "Broken pipe on Station Road", priority: "high" });
    const gB = await mk({ title: "No water in Sector 4", status: "in_progress", priority: "urgent" });
    const gDone = await mk({ status: "resolved" });
    const gRoads = await mk({ departmentId: roads._id, title: "Pothole" });
    const gNoDept = await mk({ departmentId: undefined, status: "submitted" });
    const officer = await Officer.create({ officerId: "OFF-001", name: "Neha Sharma", email: "neha@t.in", departmentId: water._id, designation: "Deputy Director", status: "active" });
    await OfficerAssignment.create({ grievanceId: gA._id, officerId: officer._id, departmentId: water._id, assignedBy: mw._id, type: "assigned" });

    console.log("Access control");
    await check("no token is 401; citizen and admin are 403 (module stays manager-only)", async () => {
        assert.equal((await call("GET", "/api/manager/escalations/summary")).status, 401);
        for (const who of ["citizen", "admin"]) {
            assert.equal((await call("GET", "/api/manager/escalations", T[who])).status, 403, who);
            assert.equal((await call("POST", "/api/manager/escalations", T[who], { grievanceId: String(gA._id), remarks: "x" })).status, 403, who);
        }
        assert.equal(await Escalation.countDocuments(), 0);
    });
    await check("a manager without a department is refused (403), never shown everything", async () => {
        assert.equal((await call("GET", "/api/manager/escalations", T.orphan)).status, 403);
        assert.equal((await call("POST", "/api/manager/escalations", T.orphan, { grievanceId: String(gA._id), remarks: "x" })).status, 403);
    });

    console.log("Summary (nothing escalated yet)");
    await check("zero escalated; Overdue and Critical are 'pending approval', not numbers", async () => {
        const r = await call("GET", "/api/manager/escalations/summary", T.mw);
        assert.equal(r.status, 200);
        assert.equal(r.body.totalEscalated, 0);
        assert.equal(r.body.overdue.available, false);
        assert.equal(r.body.critical.available, false);
        assert.match(r.body.overdue.reason, /SLA/);
        assert.match(r.body.critical.reason, /Critical/);
        assert.equal((await call("GET", "/api/manager/escalations", T.mw)).body.items.length, 0);
    });
    await check("eligible list holds only OPEN grievances of the manager's own department", async () => {
        const r = await call("GET", "/api/manager/escalations/eligible", T.mw);
        assert.deepEqual(r.body.items.map((i) => i.referenceNumber).sort(), [gA.referenceNumber, gB.referenceNumber].sort());
    });

    console.log("Escalating");
    await check("remarks are mandatory: missing, blank, whitespace-only, non-text and over 500 characters are 400", async () => {
        const id = String(gA._id);
        for (const remarks of [undefined, "", "   \n ", 123, { $gt: "" }, "x".repeat(501)]) {
            assert.equal((await call("POST", "/api/manager/escalations", T.mw, { grievanceId: id, remarks })).status, 400, JSON.stringify(remarks)?.slice(0, 20));
        }
        assert.equal((await call("POST", "/api/manager/escalations", T.mw, { remarks: "ok" })).status, 400);
        assert.equal((await call("POST", "/api/manager/escalations", T.mw, { grievanceId: "nope", remarks: "ok" })).status, 400);
        assert.equal(await Escalation.countDocuments(), 0);
    });
    await check("another department's grievance and an unknown id both answer 404; nothing is stored", async () => {
        assert.equal((await call("POST", "/api/manager/escalations", T.mw, { grievanceId: String(gRoads._id), remarks: "Not mine" })).status, 404);
        assert.equal((await call("POST", "/api/manager/escalations", T.mw, { grievanceId: String(new mongoose.Types.ObjectId()), remarks: "Nothing" })).status, 404);
        assert.equal((await call("POST", "/api/manager/escalations", T.mw, { grievanceId: String(gNoDept._id), remarks: "No dept yet" })).status, 404);
        assert.equal(await Escalation.countDocuments(), 0);
    });
    await check("a resolved (terminal) grievance cannot be escalated", async () => {
        const r = await call("POST", "/api/manager/escalations", T.mw, { grievanceId: String(gDone._id), remarks: "Too late" });
        assert.equal(r.status, 400);
        assert.equal(await Escalation.countDocuments(), 0);
    });
    await check("a valid escalation is recorded for the AUTHENTICATED manager (body user/department ignored)", async () => {
        const before = { g: await Grievance.findById(gA._id).lean(), history: await StatusHistory.countDocuments(), notes: await Notification.countDocuments() };
        const r = await call("POST", "/api/manager/escalations", T.mw, {
            grievanceId: String(gA._id), remarks: "  Pipe still leaking after 6 days  ", escalatedBy: String(mr._id), departmentId: String(roads._id),
        });
        assert.equal(r.status, 201);
        assert.equal(r.body.escalation.remarks, "Pipe still leaking after 6 days");
        const saved = await Escalation.findById(r.body.escalation.id).lean();
        assert.equal(String(saved.escalatedBy), String(mw._id));
        assert.equal(String(saved.departmentId), String(water._id));
        assert.equal(String(saved.grievanceId), String(gA._id));
        assert.equal(saved.statusAtEscalation, "assigned");
        assert.equal(saved.priorityAtEscalation, "high");
        assert.equal(String(saved.officerAtEscalationId), String(officer._id));
        // The grievance, its citizen-visible history and notifications are untouched.
        const after = await Grievance.findById(gA._id).lean();
        assert.deepEqual(after, before.g);
        assert.equal(await StatusHistory.countDocuments(), before.history);
        assert.equal(await Notification.countDocuments(), before.notes);
        // Audit trail records who did it.
        const audit = await AuditLog.findOne({ event: "grievance_escalated" }).lean();
        assert.equal(String(audit.userId), String(mw._id));
        assert.equal(audit.outcome, "success");
        assert.equal(String(audit.targetId), String(gA._id));
        assert.ok(!audit.details.includes("leaking"), "remarks text is not copied into the audit log");
    });
    await check("a grievance can be escalated again; both records are kept", async () => {
        assert.equal((await call("POST", "/api/manager/escalations", T.mw, { grievanceId: String(gA._id), remarks: "Second reminder" })).status, 201);
        assert.equal(await Escalation.countDocuments({ grievanceId: gA._id }), 2);
        assert.equal((await call("POST", "/api/manager/escalations", T.mw, { grievanceId: String(gB._id), remarks: "No supply for 3 days" })).status, 201);
    });

    console.log("Reading escalations");
    await check("summary counts distinct escalated grievances (2) and records (3)", async () => {
        const r = await call("GET", "/api/manager/escalations/summary", T.mw);
        assert.equal(r.body.totalEscalated, 2);
        assert.equal(r.body.totalEscalations, 3);
        assert.equal(r.body.overdue.available, false);
    });
    await check("list: one row per grievance, newest first, with real officer data and NO invented fields", async () => {
        const r = await call("GET", "/api/manager/escalations", T.mw);
        assert.equal(r.status, 200);
        assert.equal(r.body.pagination.total, 2);
        assert.equal(r.body.department, "Water Supply");
        assert.deepEqual(r.body.items.map((i) => i.referenceNumber), [gB.referenceNumber, gA.referenceNumber]);
        const a = r.body.items.find((i) => i.referenceNumber === gA.referenceNumber);
        const b = r.body.items.find((i) => i.referenceNumber === gB.referenceNumber);
        assert.equal(a.escalationCount, 2);
        assert.equal(a.assignedOfficer.name, "Neha Sharma");
        assert.equal(b.assignedOfficer, null, "no officer is assigned, so none is shown");
        assert.equal(a.priority, "high");
        assert.equal(b.priority, "urgent");
        for (const key of ["delay", "delayDays", "overdue", "level", "escalatedTo"]) assert.ok(!(key in a), `${key} must not exist`);
    });
    await check("list: search, priority filter, invalid filter and pagination", async () => {
        assert.deepEqual((await call("GET", "/api/manager/escalations?search=station", T.mw)).body.items.map((i) => i.title), ["Broken pipe on Station Road"]);
        assert.deepEqual((await call("GET", "/api/manager/escalations?priority=urgent", T.mw)).body.items.map((i) => i.title), ["No water in Sector 4"]);
        assert.equal((await call("GET", "/api/manager/escalations?priority=critical", T.mw)).status, 400, "Critical is not an approved priority");
        assert.equal((await call("GET", "/api/manager/escalations?search=" + "x".repeat(101), T.mw)).status, 400);
        const page = await call("GET", "/api/manager/escalations?limit=1&page=2", T.mw);
        assert.equal(page.body.items.length, 1);
        assert.equal(page.body.pagination.totalPages, 2);
    });
    await check("another department's manager sees none of it (list, summary, history, eligible)", async () => {
        assert.equal((await call("GET", "/api/manager/escalations", T.mr)).body.items.length, 0);
        assert.equal((await call("GET", "/api/manager/escalations/summary", T.mr)).body.totalEscalated, 0);
        assert.equal((await call("GET", "/api/manager/escalations/history", T.mr)).body.items.length, 0);
        assert.equal((await call("GET", `/api/manager/escalations/history?grievanceId=${gA._id}`, T.mr)).body.items.length, 0);
        assert.deepEqual((await call("GET", "/api/manager/escalations/eligible", T.mr)).body.items.map((i) => i.referenceNumber), [gRoads.referenceNumber]);
    });
    await check("history: newest first, who / when / remarks, officer at the time, no invented recipient", async () => {
        const r = await call("GET", "/api/manager/escalations/history", T.mw);
        assert.equal(r.body.items.length, 3);
        assert.equal(r.body.items[0].remarks, "No supply for 3 days");
        assert.equal(r.body.items[0].escalatedBy.name, "Mgr Water");
        assert.equal(r.body.items[0].escalatedTo, null);
        const dates = r.body.items.map((i) => +new Date(i.escalatedAt));
        assert.deepEqual([...dates].sort((x, y) => y - x), dates);
        const forA = await call("GET", `/api/manager/escalations/history?grievanceId=${gA._id}`, T.mw);
        assert.deepEqual(forA.body.items.map((i) => i.remarks), ["Second reminder", "Pipe still leaking after 6 days"]);
        assert.equal(forA.body.items[1].officerAtEscalation.name, "Neha Sharma");
        assert.equal((await call("GET", "/api/manager/escalations/history?grievanceId=bad", T.mw)).status, 400);
    });
    await check("history survives the grievance moving on (snapshot kept) and a later escalation attempt is refused", async () => {
        await Grievance.updateOne({ _id: gB._id }, { status: "resolved" });
        const h = await call("GET", `/api/manager/escalations/history?grievanceId=${gB._id}`, T.mw);
        assert.equal(h.body.items[0].statusAtEscalation, "in_progress");
        assert.equal((await call("POST", "/api/manager/escalations", T.mw, { grievanceId: String(gB._id), remarks: "again" })).status, 400);
        assert.equal((await call("GET", "/api/manager/escalations", T.mw)).body.pagination.total, 2, "still listed after resolution");
    });

    console.log("Preserved history / existing workflow");
    await check("escalation records cannot be edited or deleted through the application", async () => {
        const doc = await Escalation.findOne();
        await assert.rejects(Escalation.updateOne({ _id: doc._id }, { remarks: "changed" }), /cannot be modified/);
        await assert.rejects(Escalation.deleteMany({}), /cannot be modified/);
        await assert.rejects(Escalation.findByIdAndDelete(doc._id), /cannot be modified/);
        doc.remarks = "changed";
        await assert.rejects(doc.save(), /cannot be modified/);
        assert.equal(await Escalation.countDocuments(), 3);
    });
    await check("existing status workflow still works for an escalated grievance (assigned -> in_progress -> resolved)", async () => {
        assert.equal((await call("PATCH", `/api/grievances/${gA._id}/status`, T.mw, { status: "in_progress" })).status, 200);
        assert.equal((await call("PATCH", `/api/grievances/${gA._id}/status`, T.mw, { status: "resolved", remarks: "Pipe replaced" })).status, 200);
        assert.equal((await Grievance.findById(gA._id)).status, "resolved");
        assert.equal((await call("PATCH", `/api/grievances/${gA._id}/priority`, T.mw, { priority: "low" })).status, 200);
        assert.equal(await Escalation.countDocuments({ grievanceId: gA._id }), 2);
    });
    await check("priorities and statuses are unchanged (no Critical, no escalated status)", async () => {
        const rules = require("../utils/grievance-rules");
        assert.deepEqual(rules.PRIORITIES, ["low", "medium", "high", "urgent"]);
        assert.ok(!rules.STATUSES.includes("escalated"));
    });

    console.log(`\n${passed} checks passed${process.exitCode ? " - SOME FAILED" : ""}`);
    await mongoose.connection.dropDatabase();
    await mongoose.disconnect();
    server.close();
})().catch((e) => { console.error(e); process.exit(1); });
