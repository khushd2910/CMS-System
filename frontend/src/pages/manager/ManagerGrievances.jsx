import { useCallback, useEffect, useRef, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { ArrowLeft, Download, Search } from "lucide-react";
import PortalLayout from "../../components/layout/PortalLayout";
import Alert from "../../components/ui/Alert";
import Button from "../../components/ui/Button";
import { CATEGORIES } from "../../config/grievanceCategories";
import { managerService } from "../../services/managerService";
import { MANAGER_STATUSES, PRIORITIES, priorityLabel, statusLabel, statusSlug } from "../../utils/grievanceRules";

const PAGE_SIZE = 20;

// Groups the dashboard cards open. Each one matches what its card counts (see getManagerDashboard).
const STATUS_GROUPS = [
  { value: "submitted,assigned", label: "Pending (Submitted + Assigned)" },
  { value: "resolved,closed", label: "Resolved + Closed" },
];

const formatDate = (value) =>
  value ? new Date(value).toLocaleDateString(undefined, { day: "2-digit", month: "short", year: "numeric" }) : "—";

function readFiltersFromParams(searchParams) {
  return {
    search: searchParams.get("search") || "",
    status: searchParams.get("status") || "",
    priority: searchParams.get("priority") || "",
    category: searchParams.get("category") || "",
    fromDate: searchParams.get("fromDate") || "",
    toDate: searchParams.get("toDate") || "",
    overdue: searchParams.get("overdue") === "true",
    open: searchParams.get("open") === "true",
    page: Math.max(1, Number(searchParams.get("page")) || 1),
  };
}

export default function ManagerGrievances() {
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const applied = readFiltersFromParams(searchParams);

  const [draft, setDraft] = useState({
    search: applied.search,
    status: applied.status,
    priority: applied.priority,
    category: applied.category,
    fromDate: applied.fromDate,
    toDate: applied.toDate,
  });

  const [grievances, setGrievances] = useState([]);
  const [pagination, setPagination] = useState(null);
  const [summary, setSummary] = useState(null);
  const [loading, setLoading] = useState(true);
  const [exporting, setExporting] = useState(false);
  const [errorMessage, setErrorMessage] = useState("");
  const [exportNotice, setExportNotice] = useState("");

  useEffect(() => {
    setDraft({
      search: applied.search,
      status: applied.status,
      priority: applied.priority,
      category: applied.category,
      fromDate: applied.fromDate,
      toDate: applied.toDate,
    });
  }, [applied.search, applied.status, applied.priority, applied.category, applied.fromDate, applied.toDate]);

  useEffect(() => {
    let active = true;
    managerService
      .dashboard()
      .then((data) => {
        if (active) setSummary(data);
      })
      .catch(() => {
        // Summary strip is supplementary; list error handling covers API failures.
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
        category: applied.category,
        fromDate: applied.fromDate,
        toDate: applied.toDate,
        overdue: applied.overdue ? "true" : "",
        open: applied.open ? "true" : "",
      });
      if (requestId !== requestRef.current) return;
      setGrievances(result.grievances || []);
      setPagination(result.pagination || null);
    } catch (error) {
      if (requestId !== requestRef.current) return;
      setErrorMessage(error.message || "Could not load department grievances.");
    } finally {
      if (requestId === requestRef.current) setLoading(false);
    }
  }, [
    applied.page,
    applied.search,
    applied.status,
    applied.priority,
    applied.category,
    applied.fromDate,
    applied.toDate,
    applied.overdue,
    applied.open,
  ]);

  useEffect(() => {
    loadGrievances();
  }, [loadGrievances]);

  function applyFilters(nextDraft = draft, nextPage = 1) {
    setExportNotice("");
    if (nextDraft.fromDate && nextDraft.toDate && nextDraft.fromDate > nextDraft.toDate) {
      setErrorMessage("From date cannot be after To date.");
      return;
    }
    const params = new URLSearchParams();
    if (nextDraft.search.trim()) params.set("search", nextDraft.search.trim());
    if (nextDraft.status) params.set("status", nextDraft.status);
    if (nextDraft.priority) params.set("priority", nextDraft.priority);
    if (nextDraft.category) params.set("category", nextDraft.category);
    if (nextDraft.fromDate) params.set("fromDate", nextDraft.fromDate);
    if (nextDraft.toDate) params.set("toDate", nextDraft.toDate);
    if (applied.overdue) params.set("overdue", "true");
    if (applied.open) params.set("open", "true");
    if (nextPage > 1) params.set("page", String(nextPage));
    setSearchParams(params);
  }

  function handleSubmit(event) {
    event.preventDefault();
    applyFilters(draft, 1);
  }

  function handleReset() {
    setExportNotice("");
    setErrorMessage("");
    setDraft({ search: "", status: "", priority: "", category: "", fromDate: "", toDate: "" });
    setSearchParams(new URLSearchParams());
  }

  function goToPage(targetPage) {
    const params = new URLSearchParams(searchParams);
    if (targetPage > 1) params.set("page", String(targetPage));
    else params.delete("page");
    setSearchParams(params);
  }

  async function handleExport() {
    setExporting(true);
    setErrorMessage("");
    setExportNotice("");
    try {
      const { blob, rowCount, truncated } = await managerService.exportGrievances({
        search: applied.search.trim(),
        status: applied.status,
        priority: applied.priority,
        category: applied.category,
        fromDate: applied.fromDate,
        toDate: applied.toDate,
        overdue: applied.overdue ? "true" : "",
        open: applied.open ? "true" : "",
      });
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = `department-grievances-${new Date().toISOString().slice(0, 10)}.csv`;
      document.body.appendChild(link);
      link.click();
      link.remove();
      URL.revokeObjectURL(url);
      setExportNotice(
        truncated
          ? `Only the first ${rowCount} grievances were exported (the export limit was reached). Narrow the filters to export the rest.`
          : "Department report exported successfully."
      );
    } catch (error) {
      setErrorMessage(error.message || "Could not export department report.");
    } finally {
      setExporting(false);
    }
  }

  const hasActiveFilters = Boolean(
    applied.search ||
      applied.status ||
      applied.priority ||
      applied.category ||
      applied.fromDate ||
      applied.toDate ||
      applied.overdue ||
      applied.open
  );

  const stats = summary?.stats;
  const totalPages = pagination?.totalPages || 1;
  const pageNumbers = Array.from({ length: totalPages }, (_, index) => index + 1).slice(
    Math.max(0, applied.page - 3),
    Math.max(5, applied.page + 2)
  );

  return (
    <PortalLayout title="Department Grievance Management">
      <div className="manager-dashboard">
        <section className="manager-panel manager-grievances" aria-labelledby="dept-mgmt-heading">
          <div className="manager-grievances__header">
            <div>
              <h1 className="manager-page-title" id="dept-mgmt-heading">
                Department Grievance Management
              </h1>
              <p className="manager-grievances__sub">
                View, search and manage grievances assigned to your department
                {summary?.department?.name ? ` (${summary.department.name})` : ""}.
              </p>
            </div>
            <div className="manager-grievances__header-actions">
              <Button
                type="button"
                variant="secondary"
                onClick={handleExport}
                loading={exporting}
                loadingText="Exporting…"
                disabled={loading || !summary?.hasDepartment}
              >
                <Download size={16} aria-hidden="true" /> Export Department Report
              </Button>
              <Button type="button" variant="secondary" onClick={() => navigate("/manager/progress")}>
                Progress Monitoring
              </Button>
              <Button type="button" variant="secondary" onClick={() => navigate("/manager/dashboard")}>
                <ArrowLeft size={16} aria-hidden="true" /> Dashboard
              </Button>
            </div>
          </div>

          {summary && !summary.hasDepartment && (
            <Alert title="Department assignment required">
              Your manager account is not assigned to a department. Contact an administrator before viewing grievances.
            </Alert>
          )}

          {stats && summary?.hasDepartment && (
            <div className="manager-summary-strip" aria-label="Department grievance summary">
              <div>
                <strong>{stats.totalAssigned ?? 0}</strong>
                <span>Total Grievances</span>
              </div>
              <div>
                <strong>{stats.pending ?? 0}</strong>
                <span>Pending</span>
              </div>
              <div>
                <strong>{stats.inProgress ?? 0}</strong>
                <span>In Progress</span>
              </div>
              <div>
                <strong>{stats.resolved ?? 0}</strong>
                <span>Resolved</span>
              </div>
              <div>
                <strong>{stats.urgent ?? 0}</strong>
                <span>Urgent Priority</span>
              </div>
            </div>
          )}

          {errorMessage && (
            <Alert title="Could not load grievances">
              <div className="manager-error-row">
                <span>{errorMessage}</span>
                <button type="button" className="manager-link-btn" onClick={loadGrievances}>
                  Try again
                </button>
              </div>
            </Alert>
          )}

          {exportNotice && (
            <p className="citizen-notice" role="status">
              {exportNotice}
            </p>
          )}

          <form className="manager-search-filters" onSubmit={handleSubmit} aria-label="Search and filter grievances">
            <div className="manager-search-row">
              <div className="manager-search-row__input-wrap">
                <Search size={17} aria-hidden="true" />
                <label className="visually-hidden" htmlFor="dept-grievance-search">
                  Search by Reference Number, Citizen Name or Grievance Title
                </label>
                <input
                  id="dept-grievance-search"
                  type="search"
                  placeholder="Search by Reference Number, Citizen Name or Grievance Title…"
                  value={draft.search}
                  onChange={(event) => setDraft((current) => ({ ...current, search: event.target.value }))}
                />
              </div>
              <Button type="submit">Search</Button>
            </div>

            <div className="manager-filter-row">
              <label>
                <span>Status</span>
                <select
                  value={draft.status}
                  onChange={(event) => setDraft((current) => ({ ...current, status: event.target.value }))}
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
                  onChange={(event) => setDraft((current) => ({ ...current, priority: event.target.value }))}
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
                <span>Category</span>
                <select
                  value={draft.category}
                  onChange={(event) => setDraft((current) => ({ ...current, category: event.target.value }))}
                >
                  <option value="">All Categories</option>
                  {CATEGORIES.map((cat) => (
                    <option key={cat} value={cat}>
                      {cat}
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
                  onChange={(event) => setDraft((current) => ({ ...current, fromDate: event.target.value }))}
                />
              </label>

              <label>
                <span>To Date</span>
                <input
                  type="date"
                  value={draft.toDate}
                  min={draft.fromDate || undefined}
                  onChange={(event) => setDraft((current) => ({ ...current, toDate: event.target.value }))}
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
              Loading department grievances…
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
                      <th>Priority</th>
                      <th>Status</th>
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
                          <span className={`manager-badge manager-badge--priority-${item.priority || "medium"}`}>
                            {priorityLabel(item.priority)}
                          </span>
                        </td>
                        <td>
                          <span className={`citizen-status citizen-status--${statusSlug(item.status)}`}>
                            {statusLabel(item.status)}
                          </span>
                        </td>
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
              <p>No grievances match the current search or filters in your department.</p>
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
