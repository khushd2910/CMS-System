// Admin Reports & Analytics: access control, date ranges, totals, department / monthly aggregation, CSV and PDF.
// Run with:  MONGO_URI=mongodb://127.0.0.1:27017 MONGO_DB_NAME=cms_test JWT_SECRET=test node tests/admin-reports.test.js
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
const { execFileSync } = require("node:child_process");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const bcrypt = require("bcryptjs");
const jwt = require("jsonwebtoken");
const mongoose = require("mongoose");
const connectDB = require("../config/db");
const { app } = require("../index");
const { User, Department, Grievance } = require("../models");
const { parseReportRange, csvCell } = require("../utils/admin-report");

let server, base;
const raw = async (pathAndQuery, token) =>
    fetch(base + pathAndQuery, { headers: token ? { Authorization: `Bearer ${token}` } : {} });
const getJson = async (pathAndQuery, token) => {
    const res = await raw(pathAndQuery, token);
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

const DAY = 24 * 60 * 60 * 1000;
const ist = (text) => new Date(`${text}+05:30`);

(async () => {
    await connectDB();
    await mongoose.connection.dropDatabase();
    await Promise.all([User.init(), Department.init(), Grievance.init()]);
    server = app.listen(0);
    base = `http://127.0.0.1:${server.address().port}`;

    const pw = await bcrypt.hash("Passw0rd!", 4);
    const [water, roads, idle, old] = await Department.create([
        { name: "Water Supply" },
        { name: "Public Works" },
        { name: "Idle Department" }, // active, no grievances at all
        { name: "Old Department", isActive: false }, // inactive but has a grievance
    ]);
    const [, , citizen] = await User.create([
        { name: "Admin", email: "admin@t.in", password: pw, role: "admin" },
        { name: "Mgr Water", email: "mw@t.in", password: pw, role: "manager", departmentId: water._id },
        { name: "Private Citizen Name", email: "private.citizen@t.in", password: pw, role: "citizen" },
    ]);
    const T = { admin: await sign("admin@t.in"), mgr: await sign("mw@t.in"), citizen: await sign("private.citizen@t.in") };
    const ghost = new mongoose.Types.ObjectId(); // a department id that does not exist

    // Fixture. Expected numbers below are worked out from THIS list, not read back from the API.
    const fixture = [
        { ref: "R01", at: "2024-11-10T10:00:00", status: "resolved", days: 2, dept: water },
        { ref: "R02", at: "2025-11-05T10:00:00", status: "closed", days: 4, dept: water },
        { ref: "R03", at: "2025-11-20T10:00:00", status: "in_progress", dept: water },
        { ref: "R04", at: "2025-12-01T10:00:00", status: "submitted", dept: null },
        { ref: "R05", at: "2025-12-15T10:00:00", status: "resolved", days: 1, dept: roads },
        { ref: "R06", at: "2025-12-31T23:30:00", status: "rejected", dept: roads }, // 31 Dec, late evening IST
        { ref: "R07", at: "2026-01-01T00:10:00", status: "under_review", dept: roads }, // 1 Jan, just after midnight IST
        { ref: "R08", at: "2025-11-25T10:00:00", status: "resolved", days: 3, dept: old },
        { ref: "R09", at: "2025-11-26T10:00:00", status: "assigned", dept: { _id: ghost } },
        { ref: "R10", at: "2025-11-27T10:00:00", status: "resolved", dept: water }, // resolved but no resolution date
        { ref: "R11", at: "2025-11-28T10:00:00", status: "closed", days: -1, dept: roads }, // resolution before submission (bad data)
    ];
    for (const f of fixture) {
        const createdAt = ist(f.at);
        await Grievance.create({
            referenceNumber: f.ref, title: `Grievance ${f.ref}`, description: "Test description for reporting", category: "Other",
            citizenId: citizen._id, departmentId: f.dept?._id, status: f.status, priority: "high",
            createdAt, resolvedAt: f.days === undefined ? undefined : new Date(createdAt.getTime() + f.days * DAY),
            citizenSnapshot: { name: "Private Citizen Name", email: "private.citizen@t.in", address: "1 Secret Street" },
        });
    }

    // Independent expectations
    const inRange = (f, from, to) => {
        const t = ist(f.at).getTime();
        return (!from || t >= ist(`${from}T00:00:00`).getTime()) && (!to || t <= ist(`${to}T23:59:59.999`).getTime());
    };
    const RES = ["resolved", "closed"], PEND = ["submitted", "under_review", "assigned", "in_progress"];
    const expectSummary = (from, to) => {
        const list = fixture.filter((f) => inRange(f, from, to));
        const good = list.filter((f) => RES.includes(f.status) && f.days !== undefined && f.days >= 0);
        return {
            total: list.length,
            resolved: list.filter((f) => RES.includes(f.status)).length,
            pending: list.filter((f) => PEND.includes(f.status)).length,
            rejected: list.filter((f) => f.status === "rejected").length,
            avg: good.length ? Number((good.reduce((s, f) => s + f.days, 0) / good.length).toFixed(1)) : null,
        };
    };

    console.log("Access control");
    await check("no token -> 401 on all three report endpoints", async () => {
        for (const p of ["/reports", "/reports/export", "/reports/export-pdf"]) assert.equal((await getJson(`/api/admin/${p}`)).status, 401);
    });
    await check("citizen and manager -> 403 on all three report endpoints", async () => {
        for (const token of [T.citizen, T.mgr]) {
            for (const p of ["/reports", "/reports/export", "/reports/export-pdf"]) {
                const res = await raw(`/api/admin${p}`, token);
                assert.equal(res.status, 403, p);
            }
        }
    });
    await check("a forged role in the token is not trusted (role comes from the database)", async () => {
        const forged = jwt.sign({ userId: (await User.findOne({ email: "private.citizen@t.in" }))._id.toString(), role: "admin" }, process.env.JWT_SECRET);
        assert.equal((await getJson("/api/admin/reports", forged)).status, 403);
        assert.equal((await getJson("/api/admin/reports?role=admin", T.citizen)).status, 403);
    });
    await check("admin can open the report", async () => assert.equal((await getJson("/api/admin/reports", T.admin)).status, 200));

    console.log("Date validation");
    await check("bad dates are refused with 400 and a message", async () => {
        for (const q of ["fromDate=abc", "fromDate=2025-02-31", "toDate=2025-13-01", "fromDate=01-11-2025", "fromDate=2025-11-01&fromDate=2025-11-02"]) {
            const r = await getJson(`/api/admin/reports?${q}`, T.admin);
            assert.equal(r.status, 400, q);
            assert.ok(r.body.message, q);
            assert.equal((await raw(`/api/admin/reports/export?${q}`, T.admin)).status, 400, `csv ${q}`);
            assert.equal((await raw(`/api/admin/reports/export-pdf?${q}`, T.admin)).status, 400, `pdf ${q}`);
        }
    });
    await check("end date earlier than start date -> 400", async () => {
        const r = await getJson("/api/admin/reports?fromDate=2025-12-01&toDate=2025-11-01", T.admin);
        assert.equal(r.status, 400);
        assert.match(r.body.message, /earlier/i);
    });
    await check("parser unit checks (same day, one-sided, leap day, empty)", async () => {
        assert.equal(parseReportRange({ fromDate: "2025-11-05", toDate: "2025-11-05" }).error, undefined);
        assert.ok(parseReportRange({ fromDate: "2024-02-29" }).range.$gte);
        assert.equal(parseReportRange({ fromDate: "2025-02-29" }).error !== undefined, true);
        assert.equal(parseReportRange({}).range, null);
        assert.equal(parseReportRange({ fromDate: "", toDate: "" }).range, null);
    });

    console.log("Summary cards");
    const compare = async (from, to) => {
        const q = [from && `fromDate=${from}`, to && `toDate=${to}`].filter(Boolean).join("&");
        const r = await getJson(`/api/admin/reports?${q}`, T.admin);
        assert.equal(r.status, 200);
        const e = expectSummary(from, to);
        assert.equal(r.body.summary.total, e.total, "total");
        assert.equal(r.body.summary.resolved, e.resolved, "resolved");
        assert.equal(r.body.summary.pending, e.pending, "pending");
        assert.equal(r.body.summary.rejected, e.rejected, "rejected");
        assert.equal(r.body.summary.avgResolutionDays, e.avg, "average resolution days");
        assert.equal(r.body.summary.resolved + r.body.summary.pending + r.body.summary.rejected, r.body.summary.total, "parts add up to the total");
        return r.body;
    };
    await check("all dates: totals, resolved, pending and average match the database", async () => {
        const body = await compare();
        assert.equal(body.summary.total, 11);
        assert.equal(body.summary.avgResolutionDays, 2.5); // R01 2d, R02 4d, R05 1d, R08 3d -> 10 / 4
    });
    await check("November 2025 only", async () => { const b = await compare("2025-11-01", "2025-11-30"); assert.equal(b.summary.total, 6); }); // R02 R03 R08 R09 R10 R11
    await check("one-sided ranges (from only / to only)", async () => { await compare("2025-12-01"); await compare(undefined, "2025-11-30"); });
    await check("IST day boundaries: 31 Dec 23:30 IST is December, 1 Jan 00:10 IST is January", async () => {
        const dec = await compare("2025-12-01", "2025-12-31");
        assert.equal(dec.summary.total, 3);
        const jan = await compare("2026-01-01", "2026-01-31");
        assert.equal(jan.summary.total, 1);
        const sameDay = await compare("2026-01-01", "2026-01-01");
        assert.equal(sameDay.summary.total, 1);
    });
    await check("range with no records -> zeros, no average, empty charts (no crash)", async () => {
        const b = await compare("2030-01-01", "2030-01-31");
        assert.equal(b.summary.total, 0);
        assert.equal(b.summary.avgResolutionDays, null);
        assert.ok(b.departments.every((d) => d.total === 0));
        assert.equal(b.monthly.length, 1); // the one month asked for, shown as 0 / 0
        assert.deepEqual(b.monthly[0], { month: "2030-01", received: 0, resolved: 0 });
    });
    await check("missing or reversed resolution dates are left out of the average only", async () => {
        const all = await getJson("/api/admin/reports", T.admin);
        assert.equal(all.body.summary.resolvedWithDates, 4); // R01, R02, R05, R08
        assert.equal(all.body.summary.resolved, 6); // R01 R02 R05 R08 + R10 and R11, which are still resolved/closed
    });

    console.log("Department-wise performance");
    await check("per-department totals match; zero departments listed; inactive only when used; ghost ids ignored", async () => {
        const { body } = await getJson("/api/admin/reports", T.admin);
        const row = (n) => body.departments.find((d) => d.name === n);
        assert.deepEqual([row("Water Supply").total, row("Water Supply").resolved, row("Water Supply").pending], [4, 3, 1]); // R01,R02,R03,R10
        assert.deepEqual([row("Public Works").total, row("Public Works").resolved, row("Public Works").pending], [4, 2, 1]); // R05,R06,R07,R11
        assert.deepEqual([row("Old Department").total, row("Old Department").resolved], [1, 1]);
        assert.deepEqual([row("Idle Department").total, row("Idle Department").resolved], [0, 0]);
        assert.equal(body.departments.length, 4);
        assert.equal(body.summary.notInChart, 2, "R04 (no department) and R09 (deleted department) are not in the chart");
        assert.deepEqual(body.departments.map((d) => d.name), [...body.departments.map((d) => d.name)].sort());
    });
    await check("inactive department without grievances in range is hidden; date range applies to departments", async () => {
        const { body } = await getJson("/api/admin/reports?fromDate=2025-12-01&toDate=2025-12-31", T.admin);
        assert.equal(body.departments.find((d) => d.name === "Old Department"), undefined);
        assert.equal(body.departments.find((d) => d.name === "Public Works").total, 2); // R05, R06
        assert.equal(body.departments.find((d) => d.name === "Water Supply").total, 0);
    });

    console.log("Monthly statistics");
    await check("every month is listed (zeros filled) and years are kept apart", async () => {
        const { body } = await getJson("/api/admin/reports", T.admin);
        const months = body.monthly.map((m) => m.month);
        assert.equal(months[0], "2024-11");
        assert.equal(months[months.length - 1], "2026-01");
        assert.equal(months.length, 15);
        assert.deepEqual(body.monthly.find((m) => m.month === "2024-12"), { month: "2024-12", received: 0, resolved: 0 });
        assert.equal(body.monthly.find((m) => m.month === "2024-11").received, 1);
        assert.equal(body.monthly.find((m) => m.month === "2025-11").received, 6);
        assert.equal(body.monthly.reduce((s, m) => s + m.received, 0), 11, "received adds up to the total");
        // R01 R02 R05 R08 and R11 have a resolution date (R10 has none, so it cannot be placed in a month)
        assert.equal(body.monthly.reduce((s, m) => s + m.resolved, 0), 5, "resolved months use real resolution dates");
        assert.equal(body.monthly.find((m) => m.month === "2025-12").received, 3);
        assert.equal(body.monthly.find((m) => m.month === "2026-01").received, 1);
    });
    await check("monthly follows the selected range", async () => {
        const { body } = await getJson("/api/admin/reports?fromDate=2025-11-01&toDate=2025-12-31", T.admin);
        assert.deepEqual(body.monthly.map((m) => m.month), ["2025-11", "2025-12"]);
        assert.equal(body.monthly[0].received, 6);
        assert.equal(body.monthly[1].received, 3);
    });

    console.log("Officer section");
    await check("no officer data is produced; section is marked pending approval", async () => {
        const { body } = await getJson("/api/admin/reports", T.admin);
        assert.equal(body.officerSummary.available, false);
        assert.match(body.officerSummary.reason, /approval/i);
        assert.equal(JSON.stringify(body).includes("officers"), false);
    });

    console.log("CSV export");
    await check("CSV has the reporting columns, real rows, and respects the date range", async () => {
        const res = await raw("/api/admin/reports/export?fromDate=2025-11-01&toDate=2025-11-30", T.admin);
        assert.equal(res.status, 200);
        assert.match(res.headers.get("content-type"), /text\/csv/);
        assert.match(res.headers.get("content-disposition"), /grievance-report_2025-11-01_to_2025-11-30\.csv/);
        const text = (await res.text()).replace(/^\uFEFF/, "");
        const lines = text.split("\r\n");
        assert.equal(lines[0], '"Reference Number","Department","Submission Date","Status","Priority","Resolution Date"');
        assert.equal(lines.length - 1, 6);
        assert.equal(res.headers.get("x-export-row-count"), "6");
        const r02 = lines.find((l) => l.includes('"R02"'));
        assert.equal(r02, '"R02","Water Supply","2025-11-05","closed","high","2025-11-09"');
        assert.ok(lines.find((l) => l.includes('"R09"')).includes('"Not assigned"'), "ghost/none department shown as Not assigned");
        assert.equal(lines.find((l) => l.includes('"R03"')).endsWith('"in_progress","high",""'), true, "unresolved has an empty resolution date");
        assert.equal(lines.some((l) => l.includes('"R05"')), false, "December record is outside the range");
    });
    await check("CSV contains no citizen personal data", async () => {
        const text = await (await raw("/api/admin/reports/export", T.admin)).text();
        for (const secret of ["Private Citizen Name", "private.citizen@t.in", "Secret Street", "Test description"]) assert.equal(text.includes(secret), false, secret);
        assert.equal(text.split("\r\n").length - 1, 11);
    });
    await check("CSV cells that start with = + - @ are neutralised", async () => {
        assert.equal(csvCell("=HYPERLINK(1)"), `"'=HYPERLINK(1)"`);
        assert.equal(csvCell('a"b'), '"a""b"');
    });
    await check("empty range still gives a valid CSV with only the header", async () => {
        const text = await (await raw("/api/admin/reports/export?fromDate=2030-01-01&toDate=2030-01-02", T.admin)).text();
        assert.equal(text.replace(/^\uFEFF/, "").split("\r\n").length, 1);
    });

    console.log("PDF export");
    await check("PDF is a real, readable PDF with the period, summary and department figures", async () => {
        const res = await raw("/api/admin/reports/export-pdf?fromDate=2025-11-01&toDate=2025-11-30", T.admin);
        assert.equal(res.status, 200);
        assert.equal(res.headers.get("content-type"), "application/pdf");
        const buffer = Buffer.from(await res.arrayBuffer());
        assert.equal(buffer.subarray(0, 5).toString("latin1"), "%PDF-");
        assert.ok(buffer.subarray(-6).toString("latin1").includes("%%EOF"));
        const file = path.join(os.tmpdir(), `report-${process.pid}.pdf`);
        fs.writeFileSync(file, buffer);
        try {
            let text;
            try { text = execFileSync("pdftotext", ["-layout", file, "-"], { encoding: "utf8" }); }
            catch (error) { if (error.code === "ENOENT") { console.log("       (pdftotext not installed: text check skipped)"); return; } throw error; }
            for (const expected of ["Reports & Analytics", "01-11-2025", "30-11-2025", "Total Grievances", "Department-wise Performance", "Water Supply", "Monthly Grievance Statistics", "Nov 2025", "Pending project manager approval"]) {
                assert.ok(text.includes(expected), `PDF text should contain "${expected}"`);
            }
            assert.match(text, /Total Grievances\s+Resolved\s+Pending/);
            assert.match(text, /Water Supply\s+3\s+2\s+1/); // R02, R03, R10 in November
            assert.equal(text.includes("Private Citizen Name"), false);
        } finally { fs.unlinkSync(file); }
    });
    await check("PDF with no data and PDF with many departments/months still build", async () => {
        const empty = await raw("/api/admin/reports/export-pdf?fromDate=2030-01-01&toDate=2030-01-31", T.admin);
        assert.equal(empty.status, 200);
        const extra = Array.from({ length: 60 }, (_, i) => ({ name: `Bulk Department ${i}` }));
        await Department.insertMany(extra);
        const many = await raw("/api/admin/reports/export-pdf", T.admin);
        assert.equal(many.status, 200);
        const buffer = Buffer.from(await many.arrayBuffer());
        assert.ok((buffer.toString("latin1").match(/\/Type \/Page /g) || []).length >= 2, "long report goes onto more than one page");
    });

    console.log("Existing admin screens are unaffected");
    await check("existing /api/admin/dashboard still works", async () => assert.equal((await getJson("/api/admin/dashboard", T.admin)).status, 200));

    console.log(`\n${passed} checks passed`);
    server.close();
    await mongoose.disconnect();
})().catch((e) => { console.error(e); process.exit(1); });
