import { useCallback, useEffect, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { ArrowLeft, CheckCircle2, Clock3, Download, FileText, Hourglass, Percent } from "lucide-react";
import OfficerPerformanceSection from "../../components/manager/OfficerPerformanceSection";
import PortalLayout from "../../components/layout/PortalLayout";
import Alert from "../../components/ui/Alert";
import Button from "../../components/ui/Button";
import { managerService } from "../../services/managerService";
import { STATUSES, statusLabel } from "../../utils/grievanceRules";

const BREADCRUMB = [
  { label: "Home", to: "/" },
  { label: "Manager Dashboard", to: "/manager/dashboard" },
  { label: "Department Reports & Performance" },
];

const STATUS_COLORS = {
  submitted: "#64748b",
  under_review: "#1f4f8a",
  assigned: "#d97706",
  in_progress: "#2d74c4",
  resolved: "#2b8a61",
  rejected: "#b3261e",
  closed: "#1d5e41",
};

function formatMonthLabel(ym) {
  const match = /^(\d{4})-(\d{2})$/.exec(String(ym || ""));
  if (!match) return ym;
  return new Date(Number(match[1]), Number(match[2]) - 1, 1).toLocaleDateString(undefined, {
    month: "short",
    year: "2-digit",
  });
}

function MonthlyTrendChart({ data }) {
  if (!data.length) {
    return <p className="manager-empty">No monthly grievance activity in the selected date range.</p>;
  }

  const width = 460;
  const height = 210;
  const pad = { top: 20, right: 20, bottom: 34, left: 38 };
  const plotW = width - pad.left - pad.right;
  const plotH = height - pad.top - pad.bottom;
  const maxVal = Math.max(1, ...data.flatMap((d) => [d.received, d.resolved]));
  const stepX = data.length > 1 ? plotW / (data.length - 1) : plotW / 2;

  const pointsFor = (key) =>
    data.map((d, i) => ({
      x: data.length > 1 ? pad.left + i * stepX : pad.left + plotW / 2,
      y: pad.top + plotH - (d[key] / maxVal) * plotH,
      value: d[key],
      month: d.month,
    }));

  const receivedPts = pointsFor("received");
  const resolvedPts = pointsFor("resolved");
  const toPath = (pts) => pts.map((p, i) => `${i === 0 ? "M" : "L"}${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(" ");

  return (
    <div className="manager-trend-wrap">
      <svg
        className="manager-trend-svg"
        viewBox={`0 0 ${width} ${height}`}
        role="img"
        aria-label="Monthly grievances received versus resolved"
      >
        {[0, 0.5, 1].map((ratio) => {
          const y = pad.top + plotH - ratio * plotH;
          const tick = Math.round(ratio * maxVal);
          return (
            <g key={ratio}>
              <line x1={pad.left} y1={y} x2={width - pad.right} y2={y} stroke="#e3e8f0" strokeWidth="1" />
              <text x={pad.left - 8} y={y + 4} textAnchor="end" fontSize="11" fill="#46505e">
                {tick}
              </text>
            </g>
          );
        })}

        {data.length > 1 && (
          <>
            <path d={toPath(receivedPts)} fill="none" stroke="#1f4f8a" strokeWidth="2.5" />
            <path d={toPath(resolvedPts)} fill="none" stroke="#2b8a61" strokeWidth="2.5" />
          </>
        )}

        {receivedPts.map((p) => (
          <g key={`rec-${p.month}`}>
            <circle cx={p.x} cy={p.y} r="4.5" fill="#1f4f8a">
              <title>{`${formatMonthLabel(p.month)} — Received: ${p.value}`}</title>
            </circle>
            <text x={p.x} y={height - 10} textAnchor="middle" fontSize="11" fill="#46505e">
              {formatMonthLabel(p.month)}
            </text>
          </g>
        ))}

        {resolvedPts.map((p) => (
          <circle key={`res-${p.month}`} cx={p.x} cy={p.y} r="4.5" fill="#2b8a61">
            <title>{`${formatMonthLabel(p.month)} — Resolved: ${p.value}`}</title>
          </circle>
        ))}
      </svg>

      <div className="manager-trend-legend">
        <span><i style={{ backgroundColor: "#1f4f8a" }} aria-hidden="true" /> Received</span>
        <span><i style={{ backgroundColor: "#2b8a61" }} aria-hidden="true" /> Resolved</span>
      </div>
    </div>
  );
}

function ResolutionDonut({ resolved, pending, rate }) {
  const total = resolved + pending;
  const radius = 44;
  const circumference = 2 * Math.PI * radius;
  const resolvedLen = total > 0 ? (resolved / total) * circumference : 0;

  return (
    <div className="manager-chart">
      <div className="manager-chart__ring-wrap">
        <svg className="manager-chart__svg" viewBox="0 0 120 120" role="img" aria-label={`Resolution rate ${rate}%`}>
          <circle cx="60" cy="60" r={radius} fill="none" stroke="#e6ecf3" strokeWidth="16" />
          {total > 0 && (
            <>
              <circle
                cx="60"
                cy="60"
                r={radius}
                fill="none"
                stroke="#e09124"
                strokeWidth="16"
                strokeDasharray={`${circumference} 0`}
                transform="rotate(-90 60 60)"
              />
              {resolvedLen > 0 && (
                <circle
                  cx="60"
                  cy="60"
                  r={radius}
                  fill="none"
                  stroke="#2b8a61"
                  strokeWidth="16"
                  strokeDasharray={`${resolvedLen} ${circumference - resolvedLen}`}
                  transform="rotate(-90 60 60)"
                />
              )}
            </>
          )}
        </svg>
        <div className="manager-chart__center">
          <strong>{rate}%</strong>
          <span>Resolved</span>
        </div>
      </div>

      <ul className="manager-chart__legend">
        <li>
          <span className="manager-chart__dot" style={{ backgroundColor: "#2b8a61" }} aria-hidden="true" />
          <span className="manager-chart__legend-label">Resolved</span>
          <strong className="manager-chart__legend-count">{resolved}</strong>
        </li>
        <li>
          <span className="manager-chart__dot" style={{ backgroundColor: "#e09124" }} aria-hidden="true" />
          <span className="manager-chart__legend-label">Pending</span>
          <strong className="manager-chart__legend-count">{pending}</strong>
        </li>
      </ul>
    </div>
  );
}

export default function ManagerReports() {
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const appliedFrom = searchParams.get("fromDate") || "";
  const appliedTo = searchParams.get("toDate") || "";

  const appliedOfficer = searchParams.get("officerId") || "";
  const appliedAssignment = searchParams.get("assignmentStatus") || "";
  const [fromDate, setFromDate] = useState(appliedFrom);
  const [toDate, setToDate] = useState(appliedTo);
  const [officerFilter, setOfficerFilter] = useState(appliedOfficer);
  const [assignmentFilter, setAssignmentFilter] = useState(appliedAssignment);
  const [officerOptions, setOfficerOptions] = useState([]);
  const [report, setReport] = useState(null);
  const [loading, setLoading] = useState(true);
  const [exporting, setExporting] = useState(false);
  const [errorMessage, setErrorMessage] = useState("");
  const [exportNotice, setExportNotice] = useState("");

  useEffect(() => {
    setFromDate(appliedFrom);
    setToDate(appliedTo);
    setOfficerFilter(appliedOfficer);
    setAssignmentFilter(appliedAssignment);
  }, [appliedFrom, appliedTo, appliedOfficer, appliedAssignment]);

  const loadReports = useCallback(async () => {
    setLoading(true);
    setErrorMessage("");
    try {
      const data = await managerService.reports({ fromDate: appliedFrom, toDate: appliedTo });
      setReport(data);
    } catch (error) {
      setErrorMessage(error.message || "Could not load department reports.");
    } finally {
      setLoading(false);
    }
  }, [appliedFrom, appliedTo]);

  useEffect(() => {
    loadReports();
  }, [loadReports]);

  function handleApply(event) {
    event.preventDefault();
    setExportNotice("");
    if (fromDate && toDate && fromDate > toDate) {
      setErrorMessage("From date cannot be after To date.");
      return;
    }
    const params = new URLSearchParams();
    if (fromDate) params.set("fromDate", fromDate);
    if (toDate) params.set("toDate", toDate);
    if (officerFilter) params.set("officerId", officerFilter);
    if (assignmentFilter) params.set("assignmentStatus", assignmentFilter);
    setSearchParams(params);
  }

  function handleReset() {
    setExportNotice("");
    setErrorMessage("");
    setFromDate("");
    setToDate("");
    setOfficerFilter("");
    setAssignmentFilter("");
    setSearchParams(new URLSearchParams());
  }

  async function handleExportCsv() {
    setExporting(true);
    setErrorMessage("");
    setExportNotice("");
    try {
      const blob = await managerService.exportGrievances({ fromDate: appliedFrom, toDate: appliedTo });
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = `department-report-${new Date().toISOString().slice(0, 10)}.csv`;
      document.body.appendChild(link);
      link.click();
      link.remove();
      URL.revokeObjectURL(url);
      setExportNotice("Department report CSV exported successfully.");
    } catch (error) {
      setErrorMessage(error.message || "Could not export report.");
    } finally {
      setExporting(false);
    }
  }

  const summary = report?.summary || {
    totalReceived: 0,
    totalResolved: 0,
    totalPending: 0,
    resolutionRate: 0,
    avgResolutionDays: null,
  };
  const distribution = report?.statusDistribution || {};
  const maxStatusCount = Math.max(1, ...STATUSES.map((s) => distribution[s] || 0));

  return (
    <PortalLayout title="Department Reports & Performance" breadcrumb={BREADCRUMB}>
      <div className="manager-dashboard">
        <section className="manager-panel manager-grievances" aria-labelledby="dept-reports-heading">
          <div className="manager-grievances__header">
            <div>
              <h1 className="manager-page-title" id="dept-reports-heading">
                Department Reports &amp; Performance
              </h1>
              <p className="manager-grievances__sub">
                Department-level grievance analytics and performance metrics
                {report?.department?.name ? ` for ${report.department.name}` : ""}.
              </p>
            </div>
            <div className="manager-grievances__header-actions">
              <Button
                type="button"
                variant="secondary"
                onClick={handleExportCsv}
                loading={exporting}
                loadingText="Exporting…"
                disabled={loading || !report?.hasDepartment}
              >
                <Download size={16} aria-hidden="true" /> Export CSV
              </Button>
              <Button type="button" variant="secondary" onClick={() => navigate("/manager/dashboard")}>
                <ArrowLeft size={16} aria-hidden="true" /> Dashboard
              </Button>
            </div>
          </div>

          {report && !report.hasDepartment && (
            <Alert title="Department assignment required">
              Your manager account is not assigned to a department. Contact an administrator to view department reports.
            </Alert>
          )}

          {errorMessage && (
            <Alert title="Report error">
              <div className="manager-error-row">
                <span>{errorMessage}</span>
                <button type="button" className="manager-link-btn" onClick={loadReports}>
                  Try again
                </button>
              </div>
            </Alert>
          )}

          {exportNotice && <p className="citizen-notice" role="status">{exportNotice}</p>}

          <form className="manager-search-filters manager-search-filters--reports" onSubmit={handleApply} aria-label="Report filters">
            <div className="manager-filter-row">
              <label>
                <span>From Date</span>
                <input
                  type="date"
                  value={fromDate}
                  max={toDate || undefined}
                  onChange={(e) => setFromDate(e.target.value)}
                />
              </label>
              <label>
                <span>To Date</span>
                <input
                  type="date"
                  value={toDate}
                  min={fromDate || undefined}
                  onChange={(e) => setToDate(e.target.value)}
                />
              </label>
              <label>
                <span>Officer (officer section)</span>
                <select value={officerFilter} onChange={(e) => setOfficerFilter(e.target.value)}>
                  <option value="">All officers</option>
                  {officerOptions.map((officer) => (
                    <option key={officer.id} value={officer.id}>
                      {officer.officerId} — {officer.name}{officer.status === "inactive" ? " (inactive)" : ""}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                <span>Assignment Status (officer section)</span>
                <select value={assignmentFilter} onChange={(e) => setAssignmentFilter(e.target.value)}>
                  <option value="">All</option>
                  <option value="active">Has active cases</option>
                  <option value="completed">Has completed cases</option>
                </select>
              </label>
              <div className="manager-filter-row__actions">
                <Button type="submit" disabled={loading}>Apply Filters</Button>
                {(appliedFrom || appliedTo || appliedOfficer || appliedAssignment) && (
                  <Button type="button" variant="secondary" onClick={handleReset}>
                    Reset Filters
                  </Button>
                )}
              </div>
            </div>
          </form>

          <div className="manager-stats manager-stats--five" aria-label="Report summary statistics" aria-busy={loading}>
            <article className="manager-stat-card manager-stat-card--blue">
              <span className="manager-stat-card__icon" aria-hidden="true"><FileText size={20} /></span>
              <strong className="manager-stat-card__value">{loading && !report ? "—" : summary.totalReceived}</strong>
              <span className="manager-stat-card__label">Total Grievances Received</span>
            </article>
            <article className="manager-stat-card manager-stat-card--green">
              <span className="manager-stat-card__icon" aria-hidden="true"><CheckCircle2 size={20} /></span>
              <strong className="manager-stat-card__value">{loading && !report ? "—" : summary.totalResolved}</strong>
              <span className="manager-stat-card__label">Total Resolved</span>
            </article>
            <article className="manager-stat-card manager-stat-card--amber">
              <span className="manager-stat-card__icon" aria-hidden="true"><Clock3 size={20} /></span>
              <strong className="manager-stat-card__value">{loading && !report ? "—" : summary.totalPending}</strong>
              <span className="manager-stat-card__label">Pending Grievances</span>
            </article>
            <article className="manager-stat-card manager-stat-card--navy">
              <span className="manager-stat-card__icon" aria-hidden="true"><Hourglass size={20} /></span>
              <strong className="manager-stat-card__value">
                {loading && !report
                  ? "—"
                  : summary.avgResolutionDays !== null
                    ? `${summary.avgResolutionDays} Days`
                    : "N/A"}
              </strong>
              <span className="manager-stat-card__label">Avg. Resolution Time</span>
            </article>
            <article className="manager-stat-card manager-stat-card--teal">
              <span className="manager-stat-card__icon" aria-hidden="true"><Percent size={20} /></span>
              <strong className="manager-stat-card__value">{loading && !report ? "—" : `${summary.resolutionRate}%`}</strong>
              <span className="manager-stat-card__label">Resolution Rate</span>
            </article>
          </div>

          <div className="manager-reports-grid">
            <section className="manager-subpanel" aria-labelledby="status-dist-title">
              <h2 id="status-dist-title">Grievance Status Distribution</h2>
              {summary.totalReceived === 0 && !loading ? (
                <p className="manager-empty">No grievances in the selected date range.</p>
              ) : (
                <ul className="manager-status-bars">
                  {STATUSES.map((st) => {
                    const count = distribution[st] || 0;
                    const pct = Math.round((count / maxStatusCount) * 100);
                    return (
                      <li key={st}>
                        <div className="manager-status-bars__row">
                          <span className="manager-status-bars__label">{statusLabel(st)}</span>
                          <strong>{count}</strong>
                        </div>
                        <div className="manager-status-bars__track">
                          <span
                            style={{
                              width: `${count > 0 ? Math.max(4, pct) : 0}%`,
                              backgroundColor: STATUS_COLORS[st] || "#123a66",
                            }}
                          />
                        </div>
                      </li>
                    );
                  })}
                </ul>
              )}
            </section>

            <section className="manager-subpanel" aria-labelledby="monthly-trend-title">
              <h2 id="monthly-trend-title">Monthly Grievance Trend</h2>
              <MonthlyTrendChart data={report?.monthlyTrend || []} />
            </section>

            <section className="manager-subpanel" aria-labelledby="dept-perf-title">
              <h2 id="dept-perf-title">Department Resolution Performance</h2>
              <ResolutionDonut
                resolved={summary.totalResolved}
                pending={summary.totalPending}
                rate={summary.resolutionRate}
              />
              <dl className="citizen-detail-list manager-perf-summary">
                <div><dt>Total Received</dt><dd>{summary.totalReceived}</dd></div>
                <div><dt>Total Resolved</dt><dd>{summary.totalResolved}</dd></div>
                <div><dt>Total Pending</dt><dd>{summary.totalPending}</dd></div>
                <div><dt>Resolution Rate</dt><dd>{summary.resolutionRate}%</dd></div>
              </dl>
            </section>
          </div>

          <OfficerPerformanceSection
            filters={{ fromDate: appliedFrom, toDate: appliedTo, officerId: appliedOfficer, assignmentStatus: appliedAssignment }}
            onOptions={setOfficerOptions}
            disabled={!report?.hasDepartment}
          />

          <p className="manager-detail__muted">
            Note: overdue SLA breakdowns (no confirmed SLA rules) and PDF export (CSV export is provided) are omitted and
            require Project Manager approval.
          </p>
        </section>
      </div>
    </PortalLayout>
  );
}
