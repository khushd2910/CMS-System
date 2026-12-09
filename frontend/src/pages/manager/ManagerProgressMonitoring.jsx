import { useCallback, useEffect, useRef, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { ArrowLeft, CheckCircle2, ClipboardList, Clock3, FileText, Play, Search } from "lucide-react";
import PortalLayout from "../../components/layout/PortalLayout";
import Alert from "../../components/ui/Alert";
import Button from "../../components/ui/Button";
import { managerService } from "../../services/managerService";
import { MANAGER_STATUSES, PRIORITIES, priorityLabel, statusLabel, statusSlug } from "../../utils/grievanceRules";

const PAGE_SIZE = 20;

// Groups the summary cards open. Each one matches what its card counts (see getManagerDashboard).
const STATUS_GROUPS = [
  { value: "submitted,assigned", label: "Pending (Submitted + Assigned)" },
  { value: "resolved,closed", label: "Resolved + Closed" },
];

const SUMMARY_CARDS = [
  { key: "totalAssigned", label: "Total Assigned", icon: FileText, variant: "blue", status: "" },
  { key: "pending", label: "Pending", icon: Clock3, variant: "amber", status: "submitted,assigned" },
  { key: "inProgress", label: "In Progress", icon: Play, variant: "teal", status: "in_progress" },
  { key: "resolved", label: "Resolved", icon: CheckCircle2, variant: "green", status: "resolved,closed" },
];

const formatDate = (value) =>
  value ? new Date(value).toLocaleDateString(undefined, { day: "2-digit", month: "short", year: "numeric" }) : "—";

const formatDateTime = (value) =>
  value
    ? new Date(value).toLocaleString(undefined, {
        day: "2-digit",
        month: "short",
        year: "numeric",
        hour: "2-digit",
        minute: "2-digit",
      })
    : "—";

function readFilters(searchParams) {
  return {
    search: searchParams.get("search") || "",
    status: searchParams.get("status") || "",
    priority: searchParams.get("priority") || "",
    fromDate: searchParams.get("fromDate") || "",
    toDate: searchParams.get("toDate") || "",
    page: Math.max(1, Number(searchParams.get("page")) || 1),
  };
}

export default function ManagerProgressMonitoring() {
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const applied = readFilters(searchParams);

  const [draft, setDraft] = useState({
    search: applied.search,
    status: applied.status,
    priority: applied.priority,
    fromDate: applied.fromDate,
    toDate: applied.toDate,
  });

  const [summary, setSummary] = useState(null);
  const [grievances, setGrievances] = useState([]);
  const [pagination, setPagination] = useState(null);
  const [loading, setLoading] = useState(true);
  const [errorMessage, setErrorMessage] = useState("");

  useEffect(() => {
    setDraft({
      search: applied.search,
      status: applied.status,
      priority: applied.priority,
      fromDate: applied.fromDate,
      toDate: applied.toDate,
    });
  }, [applied.search, applied.status, applied.priority, applied.fromDate, applied.toDate]);

  useEffect(() => {
    let active = true;
    managerService
      .dashboard()
      .then((data) => {
        if (active) setSummary(data);
      })
      .catch(() => {
        // List error state handles API failures.
      });
    return () => {
      active = false;
    };
  }, []);

  const requestRef = useRef(0); // only the newest request may change the screen
  const loadGrievances = useCallback(async () => {
    const requestId = ++requestRef.current;
    setLoading(true);
    setErrorMessage("");
    try {
      const result = await managerService.grievances({
        page: applied.page,
        limit: PAGE_SIZE,
        search: applied.search.trim(),
        status: applied.status,
        priority: applied.priority,
        fromDate: applied.fromDate,
        toDate: applied.toDate,
      });
      if (requestId !== requestRef.current) return;
      setGrievances(result.grievances || []);
      setPagination(result.pagination || null);
    } catch (error) {
      if (requestId !== requestRef.current) return;
      setErrorMessage(error.message || "Could not load grievance progress.");
    } finally {
      if (requestId === requestRef.current) setLoading(false);
    }
  }, [applied.page, applied.search, applied.status, applied.priority, applied.fromDate, applied.toDate]);

  useEffect(() => {
    loadGrievances();
  }, [loadGrievances]);

  function applyFilters(nextDraft = draft, nextPage = 1) {
    if (nextDraft.fromDate && nextDraft.toDate && nextDraft.fromDate > nextDraft.toDate) {
      setErrorMessage("From date cannot be after To date.");
      return;
    }
    const params = new URLSearchParams();
    if (nextDraft.search.trim()) params.set("search", nextDraft.search.trim());
    if (nextDraft.status) params.set("status", nextDraft.status);
    if (nextDraft.priority) params.set("priority", nextDraft.priority);
    if (nextDraft.fromDate) params.set("fromDate", nextDraft.fromDate);
    if (nextDraft.toDate) params.set("toDate", nextDraft.toDate);
    if (nextPage > 1) params.set("page", String(nextPage));
    setSearchParams(params);
  }

  function handleSubmit(event) {
    event.preventDefault();
    applyFilters(draft, 1);
  }

  function handleReset() {
    setErrorMessage("");
    setDraft({ search: "", status: "", priority: "", fromDate: "", toDate: "" });
    setSearchParams(new URLSearchParams());
  }

  function goToPage(targetPage) {
    const params = new URLSearchParams(searchParams);
    if (targetPage > 1) params.set("page", String(targetPage));
    else params.delete("page");
    setSearchParams(params);
  }

  const stats = summary?.stats || {};
  const hasActiveFilters = Boolean(
    applied.search || applied.status || applied.priority || applied.fromDate || applied.toDate
  );
  const totalPages = pagination?.totalPages || 1;
  const pageNumbers = Array.from({ length: totalPages }, (_, index) => index + 1).slice(
    Math.max(0, applied.page - 3),
    Math.max(5, applied.page + 2)
  );

  return (
    <PortalLayout title="Grievance Progress Monitoring">
      <div className="manager-dashboard">
        <section className="manager-panel manager-grievances" aria-labelledby="progress-monitoring-heading">
          <div className="manager-grievances__header">
            <div>
              <h1 className="manager-page-title" id="progress-monitoring-heading">
                Grievance Progress Monitoring
              </h1>
              <p className="manager-grievances__sub">
                Monitor the progress and current status of grievances assigned to your department
                {summary?.department?.name ? ` (${summary.department.name})` : ""}.
              </p>
            </div>
            <div className="manager-grievances__header-actions">
              <Button type="button" variant="secondary" onClick={() => navigate("/manager/grievances")}>
                <ClipboardList size={16} aria-hidden="true" /> Department Grievances
              </Button>
              <Button type="button" variant="secondary" onClick={() => navigate("/manager/dashboard")}>
                <ArrowLeft size={16} aria-hidden="true" /> Dashboard
              </Button>
            </div>
          </div>

          {summary && !summary.hasDepartment && (
            <Alert title="Department assignment required">
              Your manager account is not assigned to a department. Contact an administrator before monitoring grievances.
            </Alert>
          )}

          <div className="manager-stats manager-stats--four" aria-label="Department progress summary">
            {SUMMARY_CARDS.map(({ key, label, icon: Icon, variant, status }) => (
              <button
                type="button"
                key={key}
                className={`manager-stat-card manager-stat-card--${variant}`}
                onClick={() => applyFilters({ ...draft, status }, 1)}
              >
                <span className="manager-stat-card__icon" aria-hidden="true">
                  <Icon size={20} />
                </span>
                <strong className="manager-stat-card__value">{summary ? stats[key] ?? 0 : "—"}</strong>
                <span className="manager-stat-card__label">{label}</span>
              </button>
            ))}
          </div>

          {errorMessage && (
            <Alert title="Could not load progress">
              <div className="manager-error-row">
                <span>{errorMessage}</span>
                <button type="button" className="manager-link-btn" onClick={loadGrievances}>
                  Try again
                </button>
              </div>
            </Alert>
          )}

          <form className="manager-search-filters" onSubmit={handleSubmit} aria-label="Filter progress list">
            <div className="manager-search-row">
              <div className="manager-search-row__input-wrap">
                <Search size={17} aria-hidden="true" />
                <label className="visually-hidden" htmlFor="progress-search">
                  Search by Reference Number, Citizen Name or Grievance Title
                </label>
                <input
                  id="progress-search"
                  type="search"
                  placeholder="Search by Reference Number, Citizen Name or Grievance Title…"
                  value={draft.search}
                  onChange={(event) => setDraft((c) => ({ ...c, search: event.target.value }))}
                />
              </div>
              <Button type="submit">Search</Button>
            </div>

            <div className="manager-filter-row">
              <label>
                <span>Status</span>
                <select
                  value={draft.status}
                  onChange={(event) => setDraft((c) => ({ ...c, status: event.target.value }))}
                >
                  <option value="">All Statuses</option>
                  {STATUS_GROUPS.map((group) => (
                    <option key={group.value} value={group.value}>
                      {group.label}
                    </option>
                  ))}
                  {MANAGER_STATUSES.map((item) => (
                    <option key={item} value={item}>
                      {statusLabel(item)}
                    </option>
                  ))}
                </select>
              </label>

              <label>
                <span>Priority</span>
                <select
                  value={draft.priority}
                  onChange={(event) => setDraft((c) => ({ ...c, priority: event.target.value }))}
                >
                  <option value="">All Priorities</option>
                  {PRIORITIES.map((item) => (
                    <option key={item} value={item}>
                      {priorityLabel(item)}
                    </option>
                  ))}
                </select>
              </label>

              <label>
                <span>From Date</span>
                <input
                  type="date"
                  value={draft.fromDate}
                  max={draft.toDate || undefined}
                  onChange={(event) => setDraft((c) => ({ ...c, fromDate: event.target.value }))}
                />
              </label>

              <label>
                <span>To Date</span>
                <input
                  type="date"
                  value={draft.toDate}
                  min={draft.fromDate || undefined}
                  onChange={(event) => setDraft((c) => ({ ...c, toDate: event.target.value }))}
                />
              </label>

              <div className="manager-filter-row__actions">
                <Button type="submit">Apply Filters</Button>
                {hasActiveFilters && (
                  <Button type="button" variant="secondary" onClick={handleReset}>
                    Reset Filters
                  </Button>
                )}
              </div>
            </div>
          </form>

          {loading ? (
            <p className="manager-empty" role="status">
              Loading grievance progress…
            </p>
          ) : grievances.length ? (
            <>
              <div className="manager-table-wrap">
                <table className="manager-table">
                  <thead>
                    <tr>
                      <th>Reference Number</th>
                      <th>Grievance Title</th>
                      <th>Citizen</th>
                      <th>Submission Date</th>
                      <th>Current Status</th>
                      <th>Priority</th>
                      <th>Last Updated</th>
                      <th>Action</th>
                    </tr>
                  </thead>
                  <tbody>
                    {grievances.map((item) => (
                      <tr key={item._id}>
                        <td>
                          <Link className="manager-link-btn" to={`/manager/grievances/${item._id}`}>
                            {item.referenceNumber}
                          </Link>
                        </td>
                        <td className="manager-table__title">{item.title}</td>
                        <td>{item.citizenId?.name || "—"}</td>
                        <td>{formatDate(item.createdAt)}</td>
                        <td>
                          <span className={`citizen-status citizen-status--${statusSlug(item.status)}`}>
                            {statusLabel(item.status)}
                          </span>
                        </td>
                        <td>
                          <span className={`manager-badge manager-badge--priority-${item.priority || "medium"}`}>
                            {priorityLabel(item.priority)}
                          </span>
                        </td>
                        <td>{formatDateTime(item.updatedAt)}</td>
                        <td>
                          <Link className="manager-link-btn" to={`/manager/grievances/${item._id}`}>
                            View Details
                          </Link>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              {pagination && (
                <div className="citizen-pagination">
                  <span>
                    Showing page {pagination.page} of {pagination.totalPages} ({pagination.total} grievance
                    {pagination.total === 1 ? "" : "s"})
                  </span>
                  {pagination.totalPages > 1 && (
                    <div className="manager-pagination-pages">
                      <Button
                        type="button"
                        variant="secondary"
                        disabled={pagination.page <= 1}
                        onClick={() => goToPage(pagination.page - 1)}
                      >
                        Previous
                      </Button>
                      {pageNumbers.map((num) => (
                        <button
                          key={num}
                          type="button"
                          className={`manager-page-btn ${num === pagination.page ? "is-active" : ""}`}
                          onClick={() => goToPage(num)}
                          aria-current={num === pagination.page ? "page" : undefined}
                        >
                          {num}
                        </button>
                      ))}
                      <Button
                        type="button"
                        variant="secondary"
                        disabled={pagination.page >= pagination.totalPages}
                        onClick={() => goToPage(pagination.page + 1)}
                      >
                        Next
                      </Button>
                    </div>
                  )}
                </div>
              )}
            </>
          ) : (
            <div className="manager-empty">
              <p>No grievances match the current filters in your department.</p>
              {hasActiveFilters && (
                <button type="button" className="manager-link-btn" onClick={handleReset}>
                  Reset Filters
                </button>
              )}
            </div>
          )}
        </section>
      </div>
    </PortalLayout>
  );
}
