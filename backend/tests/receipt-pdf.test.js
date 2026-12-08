// The receipt must show long titles/descriptions in full, wrap by real text width, and never put body text
// on the footer. No database. Run: node tests/receipt-pdf.test.js
process.env.JWT_SECRET = process.env.JWT_SECRET || "test-secret";
process.env.NODE_ENV = "test";
const assert = require("node:assert/strict");
const { buildReceipt } = require("../controller/citizen-actions.controller");
const { textWidth, wrapText, PAGE_H } = require("../utils/simple-pdf");

const base = { referenceNumber: "GRV-20260101-ABC123", category: "Other", status: "submitted", createdAt: new Date("2026-01-01T10:00:00Z") };
// Reads back every text operator: { page, y (from top), size, text }.
const textOps = (pdf) => pdf.pages.flatMap((ops, page) => ops.map((op) => /BT \/F\d (\S+) Tf .* ([\d.]+) ([\d.-]+) Td \((.*)\) Tj ET/.exec(op))
    .filter(Boolean).map((m) => ({ page, size: Number(m[1]), y: PAGE_H - Number(m[3]), text: m[4] })));

let passed = 0;
const check = (name, fn) => { try { fn(); passed += 1; console.log(`  ok   ${name}`); } catch (e) { console.log(`  FAIL ${name}\n       ${e.message}`); process.exitCode = 1; } };

check("a 120-character title is shown in full (not cut at 80)", () => {
    const title = "T".repeat(10) + " " + "very long title words ".repeat(5) + "END";
    const ops = textOps(buildReceipt({ grievance: { ...base, title: title.slice(0, 120), description: "d ".repeat(40) }, submittedBy: "A", departmentName: null }));
    const joined = ops.map((o) => o.text).join(" ");
    assert.ok(joined.includes(title.slice(0, 120).split(" ").pop()), "last word of the title is present");
});
check("wrapped lines fit the width using real glyph widths (wide letters wrap earlier than narrow ones)", () => {
    for (const ch of ["W", "i", "m", "."]) {
        for (const line of wrapText(`${ch} `.repeat(300), 365, 10)) assert.ok(textWidth(line, 10) <= 365 + 0.01, `${ch}: ${textWidth(line, 10)}`);
    }
    assert.ok(wrapText("W ".repeat(100), 365, 10).length > wrapText("i ".repeat(100), 365, 10).length);
});
check("one unbroken 300-character word is split instead of running off the page", () => {
    const lines = wrapText("W".repeat(300), 365, 10);
    assert.ok(lines.length > 1);
    assert.equal(lines.join(""), "W".repeat(300));
    lines.forEach((line) => assert.ok(textWidth(line, 10) <= 365));
});
check("line breaks in the description are kept", () => {
    assert.deepEqual(wrapText("first\n\nsecond", 365, 10), ["first", "", "second"]);
});
check("a long description (many short lines) runs onto more pages and no body text touches the footer", () => {
    const description = "Pothole outside the school gate\n".repeat(62).slice(0, 2000);
    const pdf = buildReceipt({ grievance: { ...base, title: "Broken street light", description }, submittedBy: "Citizen", departmentName: "Public Works" });
    assert.ok(pdf.pageCount >= 2, `pages: ${pdf.pageCount}`);
    const ops = textOps(pdf);
    const footerTop = 806 - 8;
    const body = ops.filter((o) => o.size === 10);
    body.forEach((o) => assert.ok(o.y <= 780, `body text at y=${o.y} on page ${o.page + 1}`));
    ops.filter((o) => o.size === 8).forEach((o) => assert.ok(o.y >= footerTop, `footer at y=${o.y}`));
    // every page carries the footer and its page number
    for (let page = 0; page < pdf.pageCount; page += 1) assert.ok(ops.some((o) => o.page === page && o.text === `Page ${page + 1} of ${pdf.pageCount}`));
});
check("all description words survive wrapping and paging", () => {
    const words = Array.from({ length: 300 }, (_, i) => `word${i}`);
    const pdf = buildReceipt({ grievance: { ...base, title: "x".repeat(5), description: words.join(" ") }, submittedBy: "A", departmentName: null });
    const text = textOps(pdf).filter((o) => o.size === 10).map((o) => o.text).join(" ");
    for (const w of words) assert.ok(text.includes(w), `missing ${w}`);
});
check("a withdrawn grievance shows 'withdrawn' as its status", () => {
    const text = textOps(buildReceipt({ grievance: { ...base, status: "closed", withdrawnAt: new Date(), title: "Title here", description: "d ".repeat(40) }, submittedBy: "A", departmentName: null })).map((o) => o.text);
    assert.ok(text.includes("withdrawn"));
    assert.ok(!text.includes("closed"));
});
console.log(`receipt pdf: ${passed} checks passed`);
