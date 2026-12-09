import { useCallback, useEffect, useRef, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { AlertTriangle, Clock3, Search, Star } from "lucide-react";
import PortalLayout from "../../components/layout/PortalLayout";
import Alert from "../../components/ui/Alert";
import Button from "../../components/ui/Button";
import ConfirmDialog from "../../components/grievance/ConfirmDialog";
import { managerService } from "../../services/managerService";
import { PRIORITIES, priorityLabel, statusLabel } from "../../utils/grievanceRules";
import { PENDING_TEXT, REMARKS_MAX, validateEscalationForm } from "../../utils/escalation";

// Department Manager > Escalation Management (wireframe page 8).
// Real data only. Parts without an approved business rule (overdue / SLA, "Critical" priority, escalation levels and the
// higher authority who receives an escalation, notifications) are shown as "Pending approval", never as invented values.

const PAGE_SIZE = 10;
const HISTORY_SIZE = 5;

const formatDate = (value) =>
  value ? new Date(value).toLocaleDateString(undefined, { day: "2-digit", month: "short", year: "numeric" }) : "—";
const formatDateTime = (value) =>
  value
    ? new Date(value).toLocaleString(undefined, { day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" })
    : "—";

export default function ManagerEscalations() {
  const [searchParams] = useSearchParams();
  const presetGrievanceId = searchParams.get("grievanceId") || "";

  // Summary cards
  const [summary, setSummary] = useState(null);
  const [summaryError, setSummaryError] = useState("");

  // Escalated grievances table
  const [filters, setFilters] = useState({ search: "", priority: "" });
  const [draft, setDraft] = useState({ search: "", priority: "" });
  const [page, setPage] = useState(1);
  const [list, setList] = useState({ items: [], pagination: null, department: "" });
  const [listLoading, setListLoading] = useState(true);
  const [listError, setListError] = useState("");

  // Escalation history
  const [historyPage, setHistoryPage] = useState(1);
  const [history, setHistory] = useState({ items: [], pagination: null });
  const [historyLoading, setHistoryLoading] = useState(true);
  const [historyError, setHistoryError] = useState("");

  // Escalate form
  const [eligible, setEligible] = useState([]);
  const [eligibleLoading, setEligibleLoading] = useState(true);
  const [eligibleError, setEligibleError] = useState("");
  const [eligibleHasMore, setEligibleHasMore] = useState(false);
  const [eligibleSearch, setEligibleSearch] = useState(""); // what the manager typed
  const [eligibleQuery, setEligibleQuery] = useState(""); // what is sent to the server (after a short pause in typing)
  const [form, setForm] = useState({ grievanceId: presetGrievanceId, remarks: "" });
  const [errors, setErrors] = useState({});
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState("");
  const [success, setSuccess] = useState("");
  const [refreshKey, setRefreshKey] = useState(0);

  useEffect(() => {
    let active = true;
    setSummaryError("");
    managerService
      .escalationSummary()
      .then((data) => active && setSummary(data))
      .catch((error) => active && setSummaryError(error.message || "Could not load the summary."));
    return () => { active = false; };
  }, [refreshKey]);

  const listRequestRef = useRef(0); // only the newest request may change the screen
  const loadList = useCallback(async () => {
    const requestId = ++listRequestRef.current;
    setListLoading(true);
    setListError("");
    try {
      const result = await managerService.escalations({ page, limit: PAGE_SIZE, search: filters.search, priority: filters.priority });
      if (requestId !== listRequestRef.current) return;
      setList({ items: result.items || [], pagination: result.pagination || null, department: result.department || "" });
    } catch (error) {
      if (requestId !== listRequestRef.current) return;
      setListError(error.message || "Could not load escalated grievances.");
    } finally {
      if (requestId === listRequestRef.current) setListLoading(false);
    }
  }, [page, filters, refreshKey]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => { loadList(); }, [loadList]);

  useEffect(() => {
    let active = true;
    setHistoryLoading(true);
    setHistoryError("");
    managerService
      .escalationHistory({ page: 1, limit: HISTORY_SIZE * historyPage })
      .then((result) => active && setHistory({ items: result.items || [], pagination: result.pagination || null }))
      .catch((error) => active && setHistoryError(error.message || "Could not load escalation history."))
      .finally(() => active && setHistoryLoading(false));
    return () => { active = false; };
  }, [historyPage, refreshKey]);

  // Wait a moment after typing stops, so the server is not asked on every key press.
  useEffect(() => {
    const timer = setTimeout(() => setEligibleQuery(eligibleSearch.trim()), 300);
    return () => clearTimeout(timer);
  }, [eligibleSearch]);

  // The grievance currently chosen in the form is always asked for again ("include"), so searching never drops it.
  const chosenIdRef = useRef(presetGrievanceId);
  chosenIdRef.current = form.grievanceId;

  useEffect(() => {
    let active = true;
    setEligibleLoading(true);
    setEligibleError("");
    managerService
      .escalatableGrievances({ search: eligibleQuery, include: chosenIdRef.current })
      .then((result) => {
        if (!active) return;
        setEligible(result.items || []);
        setEligibleHasMore(Boolean(result.hasMore));
      })
      .catch((error) => active && setEligibleError(error.message || "Could not load grievances."))
      .finally(() => active && setEligibleLoading(false));
    return () => { active = false; };
  }, [refreshKey, eligibleQuery]);

  function applyFilters(event) {
    event.preventDefault();
    setPage(1);
    setFilters({ search: draft.search.trim(), priority: draft.priority });
  }

  function resetFilters() {
    setDraft({ search: "", priority: "" });
    setPage(1);
    setFilters({ search: "", priority: "" });
  }

  function handleEscalateClick(event) {
    event.preventDefault();
    setSuccess("");
    const found = validateEscalationForm(form);
    setErrors(found);
    if (Object.keys(found).length) return;
    setSubmitError("");
    setConfirmOpen(true);
  }

  async function confirmEscalation() {
    setSubmitting(true);
    setSubmitError("");
    try {
      const result = await managerService.createEscalation({ grievanceId: form.grievanceId, remarks: form.remarks.trim() });
      setConfirmOpen(false);
      setSuccess(`Escalation recorded for ${result.escalation?.referenceNumber || "the grievance"}. ${PENDING_TEXT.recipient}`);
      setForm({ grievanceId: "", remarks: "" });
      setErrors({});
      setPage(1);
      setHistoryPage(1);
      setRefreshKey((value) => value + 1);
    } catch (error) {
      setSubmitError(error.message || "Could not record the escalation. Please try again.");
      // "Escalated a moment ago": the record already exists, so show it in the history and table.
      if (error.status === 409) {
        setConfirmOpen(false);
        setRefreshKey((value) => value + 1);
      }
    } finally {
      setSubmitting(false);
    }
  }

  // A grievance pre-selected from the Grievance Details link that is not open for escalation (or is not in the first
  // list of eligible grievances) must not stay selected silently: clear it and say why.
  useEffect(() => {
    if (eligibleLoading || eligibleError || !form.grievanceId) return;
    if (!eligible.some((item) => item.id === form.grievanceId)) {
      setForm((current) => ({ ...current, grievanceId: "" }));
      setErrors((current) => ({ ...current, grievanceId: "That grievance is not available for escalation. Only Assigned or In Progress grievances of your department can be escalated." }));
    }
  }, [eligible, eligibleLoading, eligibleError]); // eslint-disable-line react-hooks/exhaustive-deps

  const selected = eligible.find((item) => item.id === form.grievanceId);
  const totalPages = list.pagination?.totalPages || 1;
  const hasFilters = Boolean(filters.search || filters.priority);
  const historyTotal = history.pagination?.total || 0;

  const pendingCard = (key, label, Icon, variant, reason) => (
    <div className={`mo-card esc-card esc-card--${variant} esc-card--pending`}>
      <span className="mo-card__icon" aria-hidden="true"><Icon size={22} /></span>
      <span className="mo-card__text">
        <span>{label}</span>
        <strong className="esc-pending-tag">Pending approval</strong>
        <small className="esc-card__reason">{summary?.[key]?.reason || reason}</small>
      </span>
    </div>
  );

  return (
    <PortalLayout title="Escalation Management">
      <div className="mo-page esc-page">
        <h1 className="manager-page-title">Escalation Management</h1>

        <p className="esc-pending-banner" role="note">
          <strong>Pending approval:</strong> escalation levels, the higher authority who receives an escalation, overdue (SLA)
          rules, the “Critical” priority and notifications are not defined yet. An escalation recorded here is saved with its
          remarks and your name; it does not change the grievance and no one is notified.
        </p>

        {success && <p className="mo-notice" role="status">{success}</p>}
        {summaryError && <Alert>{summaryError}</Alert>}

        {/* A. Summary cards */}
        <div className="mo-cards" aria-label="Escalation summary">
          <div className="mo-card esc-card esc-card--red">
            <span className="mo-card__icon" aria-hidden="true"><AlertTriangle size={22} /></span>
            <span className="mo-card__text">
              <span>Total Escalated</span>
              <strong>{summary ? summary.totalEscalated : "—"}</strong>
            </span>
          </div>
          {summary?.overdue?.available ? (
            <div className="mo-card esc-card esc-card--amber">
              <span className="mo-card__icon" aria-hidden="true"><Clock3 size={22} /></span>
              <span className="mo-card__text">
                <span>Open {summary.overdue.thresholdDays}+ Days</span>
                <strong>{summary.overdue.count}</strong>
                <small className="esc-card__reason">{summary.overdue.reason || PENDING_TEXT.overdue}</small>
              </span>
            </div>
          ) : (
            pendingCard("overdue", "Overdue Cases", Clock3, "amber", PENDING_TEXT.overdue)
          )}
          {pendingCard("critical", "Critical Priority", Star, "red", PENDING_TEXT.critical)}
        </div>

        {/* B. Escalated grievances table */}
        <section className="manager-panel" aria-labelledby="esc-table-heading">
          <h2 className="mo-heading" id="esc-table-heading">Escalated Grievances</h2>
          <form className="esc-filters" onSubmit={applyFilters} aria-label="Filter escalated grievances">
            <label className="visually-hidden" htmlFor="esc-search">Search by reference number or title</label>
            <div className="manager-search-row__input-wrap esc-filters__search">
              <Search size={16} aria-hidden="true" />
              <input
                id="esc-search"
                type="search"
                maxLength={100}
                placeholder="Search reference number or title"
                value={draft.search}
                onChange={(event) => setDraft({ ...draft, search: event.target.value })}
              />
            </div>
            <label className="visually-hidden" htmlFor="esc-priority">Priority</label>
            <select id="esc-priority" value={draft.priority} onChange={(event) => setDraft({ ...draft, priority: event.target.value })}>
              <option value="">All priorities</option>
              {PRIORITIES.map((item) => <option key={item} value={item}>{priorityLabel(item)}</option>)}
            </select>
            <Button type="submit">Apply</Button>
            {hasFilters && <Button type="button" variant="secondary" onClick={resetFilters}>Reset</Button>}
          </form>

          {listError ? (
            <div className="manager-error-row">
              <Alert>{listError}</Alert>
              <button type="button" className="manager-link-btn" onClick={loadList}>Try again</button>
            </div>
          ) : listLoading ? (
            <p className="manager-empty" role="status">Loading escalated grievances…</p>
          ) : list.items.length === 0 ? (
            <p className="manager-empty" role="status">
              {hasFilters ? "No escalated grievance matches these filters." : "No grievance has been escalated yet."}
            </p>
          ) : (
            <>
              <div className="manager-table-wrap">
                <table className="manager-table esc-table">
                  <thead>
                    <tr>
                      <th scope="col">Ref. No.</th>
                      <th scope="col">Grievance Title</th>
                      <th scope="col">Department</th>
                      <th scope="col">Submission Date</th>
                      <th scope="col">Last Escalated</th>
                      <th scope="col">Priority</th>
                      <th scope="col">Action</th>
                    </tr>
                  </thead>
                  <tbody>
                    {list.items.map((item) => (
                      <tr key={item.id}>
                        <td><Link className="manager-link-btn" to={`/manager/grievances/${item.id}`}>{item.referenceNumber}</Link></td>
                        <td className="manager-table__title">
                          {item.title}
                          {item.escalationCount > 1 && <small className="esc-count"> · escalated {item.escalationCount} times</small>}
                        </td>
                        <td>{list.department || "—"}</td>
                        <td>{formatDate(item.submittedAt)}</td>
                        <td>{formatDate(item.lastEscalatedAt)}</td>
                        <td>
                          <span className={`manager-badge manager-badge--priority-${item.priority || "medium"}`}>{priorityLabel(item.priority)}</span>
                        </td>
                        <td>
                          <Link className="btn btn--primary esc-view-btn" to={`/manager/grievances/${item.id}`}>
                            View<span className="visually-hidden"> grievance {item.referenceNumber}</span>
                          </Link>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <p className="esc-note">Delay duration is not shown: no SLA / due-date rule has been approved.</p>
              {totalPages > 1 && (
                <nav className="esc-pager" aria-label="Escalated grievances pages">
                  <Button type="button" variant="secondary" disabled={page <= 1} onClick={() => setPage(page - 1)}>Previous</Button>
                  <span>Page {page} of {totalPages}</span>
                  <Button type="button" variant="secondary" disabled={page >= totalPages} onClick={() => setPage(page + 1)}>Next</Button>
                </nav>
              )}
            </>
          )}
        </section>

        <div className="esc-columns">
          {/* C. Escalate to Higher Authority */}
          <section className="manager-panel" aria-labelledby="esc-form-heading">
            <h2 className="mo-heading" id="esc-form-heading">Escalate to Higher Authority</h2>
            <form onSubmit={handleEscalateClick} noValidate className="esc-form">
              <div className={`field ${errors.grievanceId ? "field--invalid" : ""}`}>
                <label htmlFor="esc-grievance" className="field__label">Grievance <span className="field__required" aria-hidden="true">*</span></label>
                <input
                  type="search"
                  className="field__input"
                  placeholder="Search by reference number or title…"
                  aria-label="Search grievances to escalate"
                  maxLength={100}
                  value={eligibleSearch}
                  disabled={submitting}
                  onChange={(event) => setEligibleSearch(event.target.value)}
                />
                <select
                  id="esc-grievance"
                  className="field__input"
                  value={form.grievanceId}
                  disabled={eligibleLoading || submitting}
                  aria-invalid={errors.grievanceId ? "true" : undefined}
                  aria-describedby={errors.grievanceId ? "esc-grievance-error" : undefined}
                  onChange={(event) => setForm({ ...form, grievanceId: event.target.value })}
                >
                  <option value="">{eligibleLoading ? "Loading grievances…" : "Select a grievance"}</option>
                  {eligible.map((item) => (
                    <option key={item.id} value={item.id}>{item.referenceNumber} — {item.title}</option>
                  ))}
                </select>
                {errors.grievanceId && <p className="field__error" id="esc-grievance-error">{errors.grievanceId}</p>}
                {eligibleError && <p className="field__error" role="alert">{eligibleError}</p>}
                {!eligibleLoading && !eligibleError && eligible.length === 0 && (
                  <p className="esc-muted">
                    {eligibleQuery
                      ? "No open grievance matches your search."
                      : "No open grievance in your department can be escalated right now."}
                  </p>
                )}
                {!eligibleLoading && !eligibleError && eligibleHasMore && (
                  <p className="esc-muted">Showing the first 50 open grievances. Type a reference number or title to find another one.</p>
                )}
              </div>

              <div className={`field ${errors.remarks ? "field--invalid" : ""}`}>
                <label htmlFor="esc-remarks" className="field__label">Escalation Remarks <span className="field__required" aria-hidden="true">*</span></label>
                <textarea
                  id="esc-remarks"
                  className="field__input esc-textarea"
                  rows={4}
                  placeholder="Enter remarks..."
                  value={form.remarks}
                  disabled={submitting}
                  aria-invalid={errors.remarks ? "true" : undefined}
                  aria-describedby={errors.remarks ? "esc-remarks-error esc-remarks-count" : "esc-remarks-count"}
                  onChange={(event) => setForm({ ...form, remarks: event.target.value })}
                />
                <p className="esc-count-line" id="esc-remarks-count">{form.remarks.length} / {REMARKS_MAX}</p>
                {errors.remarks && <p className="field__error" id="esc-remarks-error">{errors.remarks}</p>}
              </div>

              <p className="esc-note">Escalated to: <strong>Pending approval</strong> — the higher authority is not defined yet.</p>
              <Button type="submit" disabled={eligibleLoading || submitting}>Escalate</Button>
            </form>
          </section>

          {/* D. Escalation History */}
          <section className="manager-panel" aria-labelledby="esc-history-heading">
            <h2 className="mo-heading" id="esc-history-heading">Escalation History</h2>
            {historyError ? (
              <Alert>{historyError}</Alert>
            ) : historyLoading && history.items.length === 0 ? (
              <p className="manager-empty" role="status">Loading escalation history…</p>
            ) : history.items.length === 0 ? (
              <p className="manager-empty" role="status">No escalation has been recorded yet.</p>
            ) : (
              <>
                <ol className="esc-timeline">
                  {history.items.map((entry) => (
                    <li key={entry.id} className="esc-timeline__item">
                      <span className="esc-timeline__dot" aria-hidden="true" />
                      <div>
                        <p className="esc-timeline__title">
                          Escalation recorded for <Link to={`/manager/grievances/${entry.grievanceId}`}>{entry.referenceNumber || "grievance"}</Link>
                        </p>
                        <p className="esc-timeline__time"><time dateTime={entry.escalatedAt}>{formatDateTime(entry.escalatedAt)}</time></p>
                        <p className="esc-timeline__remarks">“{entry.remarks}”</p>
                        <p className="esc-timeline__meta">
                          By {entry.escalatedBy?.name || "a manager"}
                          {entry.statusAtEscalation ? ` · status ${statusLabel(entry.statusAtEscalation)}` : ""}
                          {entry.priorityAtEscalation ? ` · priority ${priorityLabel(entry.priorityAtEscalation)}` : ""}
                        </p>
                        <p className="esc-timeline__meta">Escalated to: Pending approval</p>
                      </div>
                    </li>
                  ))}
                </ol>
                {history.items.length < historyTotal && (
                  <Button type="button" variant="secondary" loading={historyLoading} onClick={() => setHistoryPage(historyPage + 1)}>
                    Show more
                  </Button>
                )}
              </>
            )}
          </section>
        </div>
      </div>

      <ConfirmDialog
        open={confirmOpen}
        title="Escalate this grievance?"
        message="This records an escalation with your remarks and cannot be edited or deleted afterwards."
        confirmLabel="Yes, escalate"
        busyLabel="Escalating…"
        cancelLabel="Cancel"
        busy={submitting}
        error={submitError}
        onConfirm={confirmEscalation}
        onCancel={() => setConfirmOpen(false)}
      >
        {selected && (
          <p className="esc-confirm-detail">
            <strong>{selected.referenceNumber}</strong> — {selected.title}
            <br />
            <span className="esc-muted">“{form.remarks.trim()}”</span>
          </p>
        )}
      </ConfirmDialog>
    </PortalLayout>
  );
}
