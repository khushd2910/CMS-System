import { useCallback, useEffect, useRef, useState } from "react";
import { CalendarDays, CheckCircle2, Clock3, Download, FileText, Hourglass, UserCheck } from "lucide-react";
import Alert from "../../components/ui/Alert";
import Button from "../../components/ui/Button";
import { adminService } from "../../services/adminService";

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const COLORS = { total: "#1f4f8a", resolved: "#2b8a61" };

// "2025-11" -> "Nov 2025": the year stays in the label, so the same month of two years is never confused.
function monthLabel(key) {
  const [year, month] = String(key).split("-");
  return `${MONTHS[Number(month) - 1] || key} ${year}`;
}
// "2025-11-30" -> "30-11-2025" (day-month-year, as in the wireframe)
function dayLabel(day) {
  return day ? day.split("-").reverse().join("-") : "";
}
// A tidy top value for the vertical axis, so the four gridlines are whole numbers (0, 5, 10, 15, 20 ...).
function niceMax(value) {
  const quarter = Math.max(1, value) / 4;
  const power = 10 ** Math.floor(Math.log10(quarter));
  return [1, 2, 5, 10].map((n) => n * power).find((step) => step >= quarter) * 4;
}
function triggerDownload(blob, name) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = name;
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
}

function Legend({ items }) {
  return (
    <div className="admin-rep-legend">
      {items.map(([label, color]) => (
        <span key={label}><i style={{ backgroundColor: color }} aria-hidden="true" /> {label}</span>
      ))}
    </div>
  );
}

function DepartmentChart({ data }) {
  if (!data.length) return <p className="admin-empty">No departments are configured.</p>;
  const hasAny = data.some((d) => d.total > 0);
  const slot = 78; // width given to each department, so many departments scroll instead of squashing
  const height = 240;
  const pad = { top: 16, right: 12, bottom: 58, left: 40 };
  const width = Math.max(420, pad.left + pad.right + slot * data.length);
  const plotH = height - pad.top - pad.bottom;
  const top = niceMax(Math.max(1, ...data.map((d) => d.total)));
  const y = (value) => pad.top + plotH - (value / top) * plotH;
  const barW = Math.min(22, slot / 3);
  return (
    <>
      {!hasAny && <p className="admin-empty">No grievances in the selected date range.</p>}
      <div className="admin-rep-chart-scroll">
        <svg viewBox={`0 0 ${width} ${height}`} width="100%" style={{ minWidth: width }} className="admin-rep-svg" role="img"
          aria-label="Bar chart of total and resolved grievances for each department">
          {[0, 0.25, 0.5, 0.75, 1].map((r) => (
            <g key={r}>
              <line x1={pad.left} x2={width - pad.right} y1={y(top * r)} y2={y(top * r)} stroke="#e3e8f0" />
              <text x={pad.left - 6} y={y(top * r) + 4} textAnchor="end" fontSize="11" fill="#46505e">{Math.round(top * r)}</text>
            </g>
          ))}
          {data.map((d, i) => {
            const cx = pad.left + slot * i + slot / 2;
            return (
              <g key={d.departmentId}>
                <rect x={cx - barW - 1} y={y(d.total)} width={barW} height={plotH - (y(d.total) - pad.top)} fill={COLORS.total}>
                  <title>{`${d.name} — Total: ${d.total}`}</title>
                </rect>
                <rect x={cx + 1} y={y(d.resolved)} width={barW} height={plotH - (y(d.resolved) - pad.top)} fill={COLORS.resolved}>
                  <title>{`${d.name} — Resolved: ${d.resolved}`}</title>
                </rect>
                <text x={cx} y={height - pad.bottom + 16} textAnchor="middle" fontSize="11" fill="#1a2330">
                  {d.name.length > 11 ? `${d.name.slice(0, 10)}…` : d.name}
                  <title>{d.name}</title>
                </text>
                <text x={cx} y={height - pad.bottom + 30} textAnchor="middle" fontSize="10" fill="#46505e">{d.total}</text>
              </g>
            );
          })}
        </svg>
      </div>
      <Legend items={[["Total grievances", COLORS.total], ["Resolved", COLORS.resolved]]} />
    </>
  );
}

function MonthlyChart({ data }) {
  if (!data.length) return <p className="admin-empty">No grievance activity in the selected date range.</p>;
  const slot = 64;
  const height = 240;
  const pad = { top: 16, right: 22, bottom: 40, left: 40 };
  const width = Math.max(420, pad.left + pad.right + slot * data.length);
  const plotW = width - pad.left - pad.right;
  const plotH = height - pad.top - pad.bottom;
  const top = niceMax(Math.max(1, ...data.flatMap((d) => [d.received, d.resolved])));
  const x = (i) => (data.length > 1 ? pad.left + (plotW * i) / (data.length - 1) : pad.left + plotW / 2);
  const y = (value) => pad.top + plotH - (value / top) * plotH;
  const path = (key) => data.map((d, i) => `${i ? "L" : "M"}${x(i).toFixed(1)},${y(d[key]).toFixed(1)}`).join(" ");
  return (
    <>
      <div className="admin-rep-chart-scroll">
        <svg viewBox={`0 0 ${width} ${height}`} width="100%" style={{ minWidth: width }} className="admin-rep-svg" role="img"
          aria-label="Line chart of grievances received and resolved per month">
          {[0, 0.25, 0.5, 0.75, 1].map((r) => (
            <g key={r}>
              <line x1={pad.left} x2={width - pad.right} y1={y(top * r)} y2={y(top * r)} stroke="#e3e8f0" />
              <text x={pad.left - 6} y={y(top * r) + 4} textAnchor="end" fontSize="11" fill="#46505e">{Math.round(top * r)}</text>
            </g>
          ))}
          {data.length > 1 && (
            <>
              <path d={path("received")} fill="none" stroke={COLORS.total} strokeWidth="2.5" />
              <path d={path("resolved")} fill="none" stroke={COLORS.resolved} strokeWidth="2.5" />
            </>
          )}
          {data.map((d, i) => (
            <g key={d.month}>
              <circle cx={x(i)} cy={y(d.received)} r="4.5" fill={COLORS.total}><title>{`${monthLabel(d.month)} — Received: ${d.received}`}</title></circle>
              <circle cx={x(i)} cy={y(d.resolved)} r="4.5" fill={COLORS.resolved}><title>{`${monthLabel(d.month)} — Resolved: ${d.resolved}`}</title></circle>
              <text x={x(i)} y={height - 14} textAnchor="middle" fontSize="11" fill="#46505e">{monthLabel(d.month)}</text>
            </g>
          ))}
        </svg>
      </div>
      <Legend items={[["Received", COLORS.total], ["Resolved", COLORS.resolved]]} />
    </>
  );
}

export default function AdminReports() {
  const [fromDate, setFromDate] = useState("");
  const [toDate, setToDate] = useState("");
  const [applied, setApplied] = useState({ fromDate: "", toDate: "" });
  const [report, setReport] = useState(null);
  const [loading, setLoading] = useState(true);
  const [errorMessage, setErrorMessage] = useState("");
  const [rangeError, setRangeError] = useState("");
  const [exporting, setExporting] = useState("");
  const [notice, setNotice] = useState("");
  const latest = useRef(0);

  const load = useCallback(async () => {
    const ticket = (latest.current += 1);
    setLoading(true);
    try {
      const data = await adminService.report(applied);
      if (ticket !== latest.current) return; // a newer request has started: ignore this old answer
      setReport(data);
      setErrorMessage("");
    } catch (error) {
      if (ticket !== latest.current) return;
      setErrorMessage(error.message || "Could not load the report.");
    } finally {
      if (ticket === latest.current) setLoading(false);
    }
  }, [applied]);

  useEffect(() => {
    load();
  }, [load]);

  function handleApply(event) {
    event.preventDefault();
    setNotice("");
    if (fromDate && toDate && toDate < fromDate) {
      setRangeError("End date cannot be earlier than the start date.");
      return;
    }
    setRangeError("");
    setApplied({ fromDate, toDate });
  }

  function handleReset() {
    setFromDate("");
    setToDate("");
    setRangeError("");
    setNotice("");
    setApplied({ fromDate: "", toDate: "" });
  }

  async function handleExport(kind) {
    setExporting(kind);
    setNotice("");
    setErrorMessage("");
    try {
      const { blob, rowCount, truncated } = await adminService.downloadReport(kind, applied);
      const name = `grievance-report_${applied.fromDate || "start"}_to_${applied.toDate || "today"}.${kind}`;
      triggerDownload(blob, name);
      setNotice(
        kind === "csv"
          ? `CSV exported (${rowCount} grievance${rowCount === 1 ? "" : "s"}).${truncated ? " The file was limited to the newest 5,000 records; narrow the date range to export the rest." : ""}`
          : "PDF report exported."
      );
    } catch (error) {
      setErrorMessage(error.message || "Could not export the report.");
    } finally {
      setExporting("");
    }
  }

  const summary = report?.summary;
  const departments = report?.departments || [];
  const first = !report && loading;
  const periodText = applied.fromDate || applied.toDate
    ? `${applied.fromDate ? dayLabel(applied.fromDate) : "earliest"} to ${applied.toDate ? dayLabel(applied.toDate) : "latest"}`
    : "All dates";
  const cards = [
    { label: "Total Grievances", value: summary?.total, icon: FileText, tone: "blue" },
    { label: "Resolved", value: summary?.resolved, icon: CheckCircle2, tone: "green" },
    { label: "Pending", value: summary?.pending, icon: Clock3, tone: "amber" },
    {
      label: "Avg. Resolution Time",
      value: summary ? (summary.avgResolutionDays === null ? "N/A" : `${summary.avgResolutionDays} Days`) : undefined,
      icon: Hourglass,
      tone: "navy",
    },
  ];

  return (
    <section className="admin-module admin-rep" aria-labelledby="admin-reports-title">
      <header className="admin-rep__header">
        <h1 className="admin-module__title admin-rep__title" id="admin-reports-title">Reports &amp; Analytics</h1>
        <div className="admin-rep__actions">
          <form className="admin-rep__range" onSubmit={handleApply} aria-label="Report date range" noValidate>
            <CalendarDays size={18} aria-hidden="true" />
            <label>
              <span className="visually-hidden">From date</span>
              <input type="date" value={fromDate} max={toDate || undefined} onChange={(e) => setFromDate(e.target.value)} aria-invalid={Boolean(rangeError)} />
            </label>
            <span aria-hidden="true">→</span>
            <label>
              <span className="visually-hidden">To date</span>
              <input type="date" value={toDate} min={fromDate || undefined} onChange={(e) => setToDate(e.target.value)} aria-invalid={Boolean(rangeError)} />
            </label>
            <Button type="submit" disabled={loading}>Apply</Button>
            {(applied.fromDate || applied.toDate || fromDate || toDate) && (
              <Button type="button" variant="secondary" onClick={handleReset}>Reset</Button>
            )}
          </form>
          <div className="admin-rep__exports">
            <Button type="button" variant="secondary" onClick={() => handleExport("pdf")} loading={exporting === "pdf"} loadingText="Preparing…" disabled={Boolean(exporting) || loading || !report}>
              <Download size={16} aria-hidden="true" /> Export PDF
            </Button>
            <Button type="button" variant="secondary" onClick={() => handleExport("csv")} loading={exporting === "csv"} loadingText="Preparing…" disabled={Boolean(exporting) || loading || !report}>
              <Download size={16} aria-hidden="true" /> Export CSV
            </Button>
          </div>
        </div>
      </header>

      {rangeError && <p className="field__error admin-rep__range-error" role="alert">{rangeError}</p>}
      <p className="admin-module__subtitle">
        Showing grievances submitted: <strong>{periodText}</strong> (India time). Leave both dates empty to see all dates.
      </p>

      {errorMessage && (
        <Alert title="Report error">
          <span>{errorMessage}</span>{" "}
          <button type="button" className="admin-rep__retry" onClick={load}>Try again</button>
        </Alert>
      )}
      {notice && <p className="citizen-notice" role="status">{notice}</p>}

      <div className="admin-rep__cards" aria-busy={loading} aria-label="Summary statistics">
        {cards.map(({ label, value, icon: Icon, tone }) => (
          <article className={`admin-rep-card admin-rep-card--${tone}`} key={label}>
            <span className="admin-rep-card__icon" aria-hidden="true"><Icon size={22} /></span>
            <span className="admin-rep-card__label">{label}</span>
            <strong className="admin-rep-card__value">{first || value === undefined ? "—" : value}</strong>
          </article>
        ))}
      </div>
      {summary && (
        <p className="admin-rep__note">
          Pending = submitted, under review, assigned or in progress. Resolved = resolved or closed.
          {summary.rejected > 0 && ` Rejected grievances (${summary.rejected}) count only in the total.`}
          {summary.avgResolutionDays !== null && ` Average resolution time is based on ${summary.resolvedWithDates} resolved grievance${summary.resolvedWithDates === 1 ? "" : "s"} with a resolution date.`}
        </p>
      )}

      <div className="admin-rep__charts">
        <section className="admin-panel" aria-labelledby="rep-dept-title">
          <h2 id="rep-dept-title">Department-wise Performance</h2>
          {first ? <p className="admin-empty">Loading…</p> : <DepartmentChart data={departments} />}
          {!first && departments.length > 0 && (
            <div className="admin-rep__table-wrap">
              <table className="admin-rep__table">
                <caption className="visually-hidden">Department-wise grievance figures</caption>
                <thead><tr><th scope="col">Department</th><th scope="col">Total</th><th scope="col">Resolved</th><th scope="col">Pending</th></tr></thead>
                <tbody>
                  {departments.map((d) => (
                    <tr key={d.departmentId}><th scope="row">{d.name}</th><td>{d.total}</td><td>{d.resolved}</td><td>{d.pending}</td></tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          {summary?.notInChart > 0 && (
            <p className="admin-rep__note">{summary.notInChart} grievance(s) in this period are not yet assigned to a listed department.</p>
          )}
        </section>

        <section className="admin-panel" aria-labelledby="rep-month-title">
          <h2 id="rep-month-title">Monthly Grievance Statistics</h2>
          {first ? <p className="admin-empty">Loading…</p> : <MonthlyChart data={report?.monthly || []} />}
          <p className="admin-rep__note">Received uses the submission month; Resolved uses the month the grievance was resolved.</p>
        </section>
      </div>

      <section className="admin-panel admin-rep__officer" aria-labelledby="rep-officer-title">
        <h2 id="rep-officer-title"><UserCheck size={18} aria-hidden="true" /> Officer-wise Performance Summary</h2>
        <p className="admin-empty">
          Pending project manager approval. The Officer role was removed from the system, so there is no officer
          assignment data to report on. No officer figures are shown.
        </p>
      </section>
    </section>
  );
}
