import { useCallback, useEffect, useState } from "react";
import { Activity, AlertTriangle, ArrowLeft, CheckCircle2, Clock3, Download, Lock, Search } from "lucide-react";
import Alert from "../../components/ui/Alert";
import Button from "../../components/ui/Button";
import { adminService } from "../../services/adminService";
import {
  EMPTY_FILTERS, exportFileName, formatWhen, hasActiveFilters, outcomeLabel, roleLabel, targetText, targetTypeLabel,
  toQuery, userIdentifier, validateFilters,
} from "../../utils/auditLogs";

const PAGE_SIZE = 20;
const ROLE_CHOICES = ["admin", "manager", "citizen"];

function OutcomeBadge({ outcome }) {
  return <span className={`admin-outcome admin-outcome--${outcome || "unknown"}`}>{outcomeLabel(outcome)}</span>;
}

// One label / value row; an empty value reads "Not recorded" instead of staying blank.
function Row({ label, children }) {
  return (
    <div>
      <dt>{label}</dt>
      <dd>{children || <span className="admin-detail__missing">Not recorded</span>}</dd>
    </div>
  );
}

// One record in full. Read-only: there is nothing here that edits or deletes a log.
function ActivityLogDetail({ id, onBack }) {
  const [log, setLog] = useState(null);
  const [loading, setLoading] = useState(true);
  const [errorMessage, setErrorMessage] = useState("");

  useEffect(() => {
    let active = true;
    setLoading(true);
    adminService.auditLog(id)
      .then((result) => { if (active) { setLog(result.log); setErrorMessage(""); } })
      .catch((error) => { if (active) setErrorMessage(error.message || "Could not load this activity."); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [id]);

  const backButton = (
    <Button type="button" variant="secondary" onClick={onBack}>
      <ArrowLeft size={16} aria-hidden="true" /> Back to activity logs
    </Button>
  );

  if (loading) {
    return <section className="admin-module"><div className="admin-panel"><p className="admin-empty" role="status">Loading activity…</p></div></section>;
  }
  if (errorMessage || !log) {
    return (
      <section className="admin-module">
        <Alert title="Activity details">{errorMessage || "This activity could not be found."}</Alert>
        <div className="admin-form-actions">{backButton}</div>
      </section>
    );
  }

  return (
    <section className="admin-module" aria-labelledby="activity-detail-title">
      <header className="admin-module__header">
        <div>
          <p className="admin-eyebrow">Activity details</p>
          <h1 className="admin-module__title" id="activity-detail-title">{log.eventLabel || log.event}</h1>
          <p className="admin-module__subtitle">{formatWhen(log.createdAt)}</p>
        </div>
        {backButton}
      </header>

      <div className="admin-detail">
        <div className="admin-detail__stack">
          <section className="admin-panel" aria-labelledby="activity-who-title">
            <h2 id="activity-who-title">Who</h2>
            <dl className="admin-detail-list">
              <Row label="User identifier">{userIdentifier(log) === "—" ? "" : userIdentifier(log)}</Row>
              <Row label="User name">{log.userId?.name}</Row>
              <Row label="Role">{log.role ? roleLabel(log.role) : ""}</Row>
              <Row label="IP address">{log.ip}</Row>
              <Row label="Browser (user agent)">{log.userAgent}</Row>
            </dl>
          </section>
          <section className="admin-panel" aria-labelledby="activity-what-title">
            <h2 id="activity-what-title">What happened</h2>
            <dl className="admin-detail-list">
              <Row label="Activity">{log.eventLabel}</Row>
              <Row label="Event code">{log.event}</Row>
              <Row label="Outcome"><OutcomeBadge outcome={log.outcome} /></Row>
              <Row label="Reason">{log.reasonLabel}</Row>
              <Row label="Details">{log.details}</Row>
              <Row label="Date and time">{formatWhen(log.createdAt)}</Row>
            </dl>
          </section>
        </div>
        <div className="admin-detail__stack">
          <section className="admin-panel" aria-labelledby="activity-target-title">
            <h2 id="activity-target-title">Record affected</h2>
            <dl className="admin-detail-list">
              <Row label="Target type">{log.targetType ? targetTypeLabel(log.targetType) : ""}</Row>
              <Row label="Reference">{log.targetLabel}</Row>
              <Row label="Target ID">{log.targetId}</Row>
            </dl>
          </section>
          <section className="admin-panel" aria-labelledby="activity-note-title">
            <h2 id="activity-note-title">About this record</h2>
            <p className="admin-detail__hint">
              Activity records are permanent. They cannot be edited or deleted from the portal. Passwords, one-time codes and
              session tokens are never stored in them.
            </p>
          </section>
        </div>
      </div>
    </section>
  );
}

export default function AdminActivityLogs() {
  const [summary, setSummary] = useState(null);
  const [summaryError, setSummaryError] = useState("");
  const [draft, setDraft] = useState(EMPTY_FILTERS); // what is typed in the form
  const [applied, setApplied] = useState(EMPTY_FILTERS); // what the table is using
  const [formError, setFormError] = useState("");
  const [page, setPage] = useState(1);
  const [logs, setLogs] = useState([]);
  const [pagination, setPagination] = useState(null);
  const [loading, setLoading] = useState(true);
  const [errorMessage, setErrorMessage] = useState("");
  const [selectedId, setSelectedId] = useState("");
  const [exporting, setExporting] = useState(false);
  const [exportNotice, setExportNotice] = useState("");
  const [exportError, setExportError] = useState("");

  const loadSummary = useCallback(() => {
    adminService.auditLogSummary()
      .then((result) => { setSummary(result); setSummaryError(""); })
      .catch((error) => setSummaryError(error.message || "Could not load the activity summary."));
  }, []);

  useEffect(() => { loadSummary(); }, [loadSummary]);

  // Loads a page whenever the applied filters or the page change. A slow old answer never replaces a newer one.
  useEffect(() => {
    if (selectedId) return undefined;
    let active = true;
    setLoading(true);
    adminService.auditLogs({ ...toQuery(applied), page, limit: PAGE_SIZE })
      .then((result) => {
        if (!active) return;
        setLogs(result.logs);
        setPagination(result.pagination);
        setErrorMessage("");
      })
      .catch((error) => { if (active) setErrorMessage(error.message || "Could not load activity logs."); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [applied, page, selectedId]);

  function change(field, value) {
    setDraft((current) => ({ ...current, [field]: value }));
  }

  function applyFilters(event) {
    event.preventDefault();
    const problem = validateFilters(draft);
    setFormError(problem);
    if (problem) return; // nothing is sent while the form has a mistake
    setExportNotice("");
    setExportError("");
    setPage(1);
    setApplied({ ...draft, search: draft.search.trim() });
  }

  function resetFilters() {
    setDraft(EMPTY_FILTERS);
    setApplied(EMPTY_FILTERS);
    setFormError("");
    setExportNotice("");
    setExportError("");
    setPage(1);
  }

  async function exportCsv() {
    if (exporting) return; // no double clicks
    setExporting(true);
    setExportNotice("");
    setExportError("");
    try {
      const { blob, rowCount, truncated } = await adminService.exportAuditLogs(toQuery(applied));
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = exportFileName();
      document.body.appendChild(link);
      link.click();
      link.remove();
      URL.revokeObjectURL(url);
      setExportNotice(
        truncated
          ? `Exported the newest ${rowCount} records. More records match these filters; narrow the dates to export the rest.`
          : `Exported ${rowCount} record${rowCount === 1 ? "" : "s"} matching the current filters.`
      );
      loadSummary(); // the export itself is now an activity
    } catch (error) {
      setExportError(error.message || "Could not export the activity logs.");
    } finally {
      setExporting(false);
    }
  }

  if (selectedId) return <ActivityLogDetail id={selectedId} onBack={() => setSelectedId("")} />;

  const filters = summary?.filters;
  const total = pagination?.total || 0;
  const totalPages = Math.max(1, pagination?.totalPages || 1);
  const firstShown = total ? (page - 1) * PAGE_SIZE + 1 : 0;
  const lastShown = Math.min(total, page * PAGE_SIZE);
  const filtered = hasActiveFilters(applied);

  const cards = [
    { key: "total", label: "Total activity logs", icon: Activity, variant: "blue" },
    { key: "successful", label: "Successful activities", icon: CheckCircle2, variant: "green" },
    { key: "failed", label: "Failed activities", icon: AlertTriangle, variant: "red" },
    { key: "blocked", label: "Blocked attempts", icon: Lock, variant: "gold" },
    { key: "recent", label: `Recent (last ${summary?.recentWindowHours ?? 24} hours)`, icon: Clock3, variant: "teal" },
  ];

  return (
    <section className="admin-module" aria-labelledby="activity-logs-title">
      <header className="admin-module__header">
        <div>
          <p className="admin-eyebrow">Monitoring</p>
          <h1 className="admin-module__title" id="activity-logs-title">Activity Logs</h1>
          <p className="admin-module__subtitle">
            Sign-ins and important changes made in the portal. Records are permanent and cannot be edited or deleted here.
          </p>
        </div>
      </header>

      {summaryError && <Alert title="Activity summary">{summaryError}</Alert>}
      <section className="admin-metric-grid admin-metric-grid--five" aria-label="Activity summary">
        {cards.map(({ key, label, icon: Icon, variant }) => (
          <article className={`admin-metric admin-metric--${variant}`} key={key}>
            <span className="admin-metric__icon"><Icon size={20} aria-hidden="true" /></span>
            <strong className="admin-metric__value">{summary ? summary[key] : "—"}</strong>
            <span className="admin-metric__label">{label}</span>
          </article>
        ))}
      </section>

      <form className="admin-panel admin-log-filters" onSubmit={applyFilters} aria-label="Filter activity logs" noValidate>
        <div className="admin-log-filters__grid">
          <div className="admin-log-field admin-log-field--wide">
            <label htmlFor="log-search">Search user</label>
            <div className="admin-search admin-log-search">
              <Search size={17} aria-hidden="true" />
              <input id="log-search" value={draft.search} maxLength={100} placeholder="E-mail or name"
                onChange={(event) => change("search", event.target.value)} />
            </div>
          </div>
          <div className="admin-log-field">
            <label htmlFor="log-role">Role</label>
            <select id="log-role" className="admin-filter" value={draft.role} onChange={(event) => change("role", event.target.value)}>
              <option value="">All roles</option>
              {(filters?.roles || ROLE_CHOICES).map((value) => <option key={value} value={value}>{roleLabel(value)}</option>)}
            </select>
          </div>
          <div className="admin-log-field">
            <label htmlFor="log-event">Activity</label>
            <select id="log-event" className="admin-filter" value={draft.event} onChange={(event) => change("event", event.target.value)}>
              <option value="">All activities</option>
              {(filters?.events || []).map((item) => <option key={item.value} value={item.value}>{item.label}</option>)}
            </select>
          </div>
          <div className="admin-log-field">
            <label htmlFor="log-outcome">Outcome</label>
            <select id="log-outcome" className="admin-filter" value={draft.outcome} onChange={(event) => change("outcome", event.target.value)}>
              <option value="">All outcomes</option>
              {(filters?.outcomes || ["success", "failure", "blocked"]).map((value) => <option key={value} value={value}>{outcomeLabel(value)}</option>)}
            </select>
          </div>
          <div className="admin-log-field">
            <label htmlFor="log-target">Target type</label>
            <select id="log-target" className="admin-filter" value={draft.targetType} onChange={(event) => change("targetType", event.target.value)}>
              <option value="">All targets</option>
              {(filters?.targetTypes || []).map((value) => <option key={value} value={value}>{targetTypeLabel(value)}</option>)}
            </select>
          </div>
          <div className="admin-log-field">
            <label htmlFor="log-from">From date</label>
            <input id="log-from" type="date" className="admin-filter" value={draft.from} max={draft.to || undefined}
              onChange={(event) => change("from", event.target.value)} />
          </div>
          <div className="admin-log-field">
            <label htmlFor="log-to">To date</label>
            <input id="log-to" type="date" className="admin-filter" value={draft.to} min={draft.from || undefined}
              onChange={(event) => change("to", event.target.value)} />
          </div>
        </div>
        {formError && <p className="admin-log-filters__error" role="alert">{formError}</p>}
        <div className="admin-log-filters__actions">
          <Button type="submit" disabled={loading}>Apply Filters</Button>
          <Button type="button" variant="secondary" onClick={resetFilters}>Reset Filters</Button>
          <Button type="button" variant="secondary" onClick={exportCsv} loading={exporting} loadingText="Preparing file…"
            disabled={loading || total === 0}>
            <Download size={16} aria-hidden="true" /> Export CSV
          </Button>
        </div>
      </form>

      {errorMessage && <Alert title="Activity logs">{errorMessage}</Alert>}
      {exportError && <Alert title="Export">{exportError}</Alert>}
      {exportNotice && <p className="admin-notice" role="status">{exportNotice}</p>}

      {loading ? (
        <div className="admin-panel"><p className="admin-empty" role="status">Loading activity logs…</p></div>
      ) : logs.length === 0 ? (
        <div className="admin-panel">
          <p className="admin-empty">{filtered ? "No activity matches these filters." : "No activity has been recorded yet."}</p>
        </div>
      ) : (
        <div className="admin-panel">
          <div className="admin-table-wrap">
            <table className="admin-table admin-log-table">
              <caption className="visually-hidden">Activity logs, newest first</caption>
              <thead>
                <tr>
                  <th scope="col">Date and time</th>
                  <th scope="col">User</th>
                  <th scope="col">Role</th>
                  <th scope="col">Activity</th>
                  <th scope="col">Target</th>
                  <th scope="col">Outcome</th>
                  <th scope="col">Reason</th>
                  <th scope="col">Action</th>
                </tr>
              </thead>
              <tbody>
                {logs.map((log) => (
                  <tr key={log._id}>
                    <td>{formatWhen(log.createdAt)}</td>
                    <td className="admin-log-table__user">{userIdentifier(log)}</td>
                    <td>{log.role ? roleLabel(log.role) : "—"}</td>
                    <td>{log.eventLabel || log.event}</td>
                    <td>
                      {log.targetType ? (
                        <>
                          {targetTypeLabel(log.targetType)}
                          <span className="admin-table__sub">{targetText(log)}</span>
                        </>
                      ) : "—"}
                    </td>
                    <td><OutcomeBadge outcome={log.outcome} /></td>
                    <td>{log.reasonLabel || "—"}</td>
                    <td>
                      <button type="button" className="admin-text-button" onClick={() => setSelectedId(log._id)}
                        aria-label={`View details: ${log.eventLabel || log.event}, ${formatWhen(log.createdAt)}`}>
                        View Details
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="admin-pagination">
            <span>Showing {firstShown}–{lastShown} of {total} record{total === 1 ? "" : "s"}</span>
            <div className="admin-pagination__controls">
              <Button type="button" variant="secondary" disabled={page <= 1 || loading} onClick={() => setPage((value) => value - 1)}>Previous</Button>
              <span>Page {page} of {totalPages}</span>
              <Button type="button" variant="secondary" disabled={page >= totalPages || loading} onClick={() => setPage((value) => value + 1)}>Next</Button>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
