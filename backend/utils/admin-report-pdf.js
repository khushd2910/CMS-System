// Lays out the admin report as a PDF: summary, department chart + table, monthly chart + table.
const { SimplePdf, PAGE_W, PAGE_H } = require("./simple-pdf");

const NAVY = [20, 45, 84];
const BURGUNDY = [122, 28, 46];
const BLUE = [31, 79, 138];
const GREEN = [43, 138, 97];
const GREY = [90, 100, 115];
const LIGHT = [230, 236, 244];
const M = 40; // page margin
const BOTTOM = PAGE_H - 50;

const formatDay = (day) => (day ? day.split("-").reverse().join("-") : "");
const monthLabel = (key) => {
    const [y, m] = key.split("-");
    return `${["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"][Number(m) - 1]} ${y}`;
};
const clip = (text, max) => (String(text).length > max ? `${String(text).slice(0, max - 1)}...` : String(text));

const buildReportPdf = ({ report, fromDate, toDate, adminName }) => {
    const pdf = new SimplePdf();
    let y = 0;
    const pageHeader = () => {
        pdf.rect(0, 0, PAGE_W, 58, NAVY);
        pdf.text(M, 27, "NATIONAL GRIEVANCE REDRESSAL PORTAL", { size: 13, bold: true, color: [255, 255, 255] });
        pdf.text(M, 45, "Reports & Analytics (Administrator)", { size: 9, color: [215, 225, 240] });
        y = 84;
    };
    const ensure = (needed) => {
        if (y + needed > BOTTOM) {
            pdf.addPage();
            pageHeader();
        }
    };
    const heading = (title) => {
        ensure(40);
        pdf.text(M, y, title, { size: 12, bold: true, color: BURGUNDY });
        pdf.line(M, y + 6, PAGE_W - M, y + 6);
        y += 22;
    };

    pageHeader();
    pdf.text(M, y, "Reports & Analytics", { size: 18, bold: true, color: BURGUNDY });
    y += 20;
    const period = fromDate || toDate
        ? `${fromDate ? formatDay(fromDate) : "earliest"}  to  ${toDate ? formatDay(toDate) : "latest"}`
        : "All dates";
    pdf.text(M, y, `Period (by submission date, India time): ${period}`, { size: 10, color: GREY });
    y += 14;
    const generated = new Date(report.generatedAt).toLocaleString("en-IN", { timeZone: "Asia/Kolkata" });
    pdf.text(M, y, `Generated: ${generated} IST${adminName ? `  |  By: ${adminName}` : ""}`, { size: 9, color: GREY });
    y += 26;

    // Summary cards
    const { summary } = report;
    const cards = [
        ["Total Grievances", String(summary.total)],
        ["Resolved", String(summary.resolved)],
        ["Pending", String(summary.pending)],
        ["Avg. Resolution Time", summary.avgResolutionDays === null ? "No data" : `${summary.avgResolutionDays} days`],
    ];
    const cardW = (PAGE_W - 2 * M - 3 * 10) / 4;
    cards.forEach(([label, value], index) => {
        const x = M + index * (cardW + 10);
        pdf.rect(x, y, cardW, 54, LIGHT);
        pdf.text(x + cardW / 2, y + 20, label, { size: 8.5, color: GREY, align: "center" });
        pdf.text(x + cardW / 2, y + 41, value, { size: 15, bold: true, color: NAVY, align: "center" });
    });
    y += 66;
    pdf.text(M, y, "Pending = submitted, under review, assigned or in progress. Resolved = resolved or closed.", { size: 8, color: GREY });
    y += 11;
    pdf.text(M, y, `Rejected grievances (counted in the total only): ${summary.rejected}`, { size: 8, color: GREY });
    y += 24;

    // Department chart: horizontal bars so any number of departments stays readable.
    heading("Department-wise Performance");
    if (!report.departments.length) {
        pdf.text(M, y, "No departments to show.", { size: 10, color: GREY });
        y += 18;
    } else {
        const max = Math.max(1, ...report.departments.map((d) => d.total));
        const labelW = 150;
        const barMax = PAGE_W - 2 * M - labelW - 40;
        pdf.rect(M, y - 8, 8, 8, BLUE);
        pdf.text(M + 12, y, "Total", { size: 8, color: GREY });
        pdf.rect(M + 50, y - 8, 8, 8, GREEN);
        pdf.text(M + 62, y, "Resolved", { size: 8, color: GREY });
        y += 14;
        report.departments.forEach((d) => {
            ensure(26);
            pdf.text(M, y + 8, clip(d.name, 28), { size: 9 });
            pdf.rect(M + labelW, y, Math.max(0.5, (d.total / max) * barMax), 8, BLUE);
            pdf.text(M + labelW + (d.total / max) * barMax + 4, y + 7, String(d.total), { size: 8, color: GREY });
            pdf.rect(M + labelW, y + 10, Math.max(0.5, (d.resolved / max) * barMax), 8, GREEN);
            pdf.text(M + labelW + (d.resolved / max) * barMax + 4, y + 17, String(d.resolved), { size: 8, color: GREY });
            y += 24;
        });
        y += 16;
        // Department table
        ensure(40);
        const cols = [M, M + 250, M + 340, M + 430];
        pdf.rect(M, y - 11, PAGE_W - 2 * M, 16, LIGHT);
        ["Department", "Total", "Resolved", "Pending"].forEach((t, i) => pdf.text(cols[i] + 4, y, t, { size: 9, bold: true, color: NAVY }));
        y += 16;
        report.departments.forEach((d) => {
            ensure(16);
            pdf.text(cols[0] + 4, y, clip(d.name, 44), { size: 9 });
            pdf.text(cols[1] + 4, y, String(d.total), { size: 9 });
            pdf.text(cols[2] + 4, y, String(d.resolved), { size: 9 });
            pdf.text(cols[3] + 4, y, String(d.pending), { size: 9 });
            y += 14;
        });
        if (summary.notInChart > 0) {
            ensure(16);
            pdf.text(M + 4, y, `${summary.notInChart} grievance(s) in this period are not yet assigned to a listed department.`, { size: 8, color: GREY });
            y += 14;
        }
    }
    y += 12;

    // Monthly chart: a line chart, then a table
    heading("Monthly Grievance Statistics");
    if (!report.monthly.length) {
        pdf.text(M, y, "No grievance activity in this period.", { size: 10, color: GREY });
        y += 18;
    } else {
        ensure(190);
        const chartH = 120;
        const left = M + 30;
        const plotW = PAGE_W - M - left - 10;
        const max = Math.max(1, ...report.monthly.flatMap((m) => [m.received, m.resolved]));
        const top = y;
        pdf.line(left, top, left, top + chartH);
        pdf.line(left, top + chartH, left + plotW, top + chartH);
        pdf.text(left - 4, top + 4, String(max), { size: 8, color: GREY, align: "right" });
        pdf.text(left - 4, top + chartH, "0", { size: 8, color: GREY, align: "right" });
        const step = report.monthly.length > 1 ? plotW / (report.monthly.length - 1) : 0;
        const px = (i) => (report.monthly.length > 1 ? left + i * step : left + plotW / 2);
        const py = (v) => top + chartH - (v / max) * chartH;
        const every = Math.ceil(report.monthly.length / 10);
        [["received", BLUE], ["resolved", GREEN]].forEach(([key, color]) => {
            report.monthly.forEach((m, i) => {
                if (i > 0) pdf.line(px(i - 1), py(report.monthly[i - 1][key]), px(i), py(m[key]), { color, width: 1.6 });
            });
            report.monthly.forEach((m, i) => pdf.rect(px(i) - 2, py(m[key]) - 2, 4, 4, color));
        });
        report.monthly.forEach((m, i) => {
            if (i % every === 0) pdf.text(px(i), top + chartH + 13, monthLabel(m.month), { size: 7.5, color: GREY, align: "center" });
        });
        y = top + chartH + 30;
        pdf.rect(M, y - 8, 8, 8, BLUE);
        pdf.text(M + 12, y, "Received", { size: 8, color: GREY });
        pdf.rect(M + 60, y - 8, 8, 8, GREEN);
        pdf.text(M + 72, y, "Resolved", { size: 8, color: GREY });
        y += 18;
        const cols = [M, M + 200, M + 330];
        pdf.rect(M, y - 11, PAGE_W - 2 * M, 16, LIGHT);
        ["Month", "Received", "Resolved"].forEach((t, i) => pdf.text(cols[i] + 4, y, t, { size: 9, bold: true, color: NAVY }));
        y += 16;
        report.monthly.forEach((m) => {
            ensure(16);
            pdf.text(cols[0] + 4, y, monthLabel(m.month), { size: 9 });
            pdf.text(cols[1] + 4, y, String(m.received), { size: 9 });
            pdf.text(cols[2] + 4, y, String(m.resolved), { size: 9 });
            y += 14;
        });
    }
    y += 16;

    heading("Officer-wise Performance Summary");
    ensure(30);
    pdf.text(M, y, "Pending project manager approval. The Officer role was removed from the system, so no officer data exists.", { size: 9, color: GREY });

    return pdf.toBuffer();
};

module.exports = { buildReportPdf };
