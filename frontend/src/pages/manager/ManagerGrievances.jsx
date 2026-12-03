import { useEffect, useState } from "react";
import { ArrowLeft, Search } from "lucide-react";
import Alert from "../../components/ui/Alert";
import Button from "../../components/ui/Button";
import { managerService } from "../../services/managerService";
import { PRIORITIES, STATUSES, priorityLabel, statusLabel, statusSlug } from "../../utils/grievanceRules";
import ManagerGrievanceDetail from "./ManagerGrievanceDetail";

const PAGE_SIZE = 20;

const formatDate = (value) => (value ? new Date(value).toLocaleDateString(undefined, { day: "2-digit", month: "short", year: "numeric" }) : "—");

export default function ManagerGrievances({
  initialFilters = {},
  initialGrievanceId = "",
  onBackToDashboard,
  onChanged,
}) {
  const [grievances, setGrievances] = useState([]);
  const [pagination, setPagination] = useState(null);
  const [search, setSearch] = useState(initialFilters.search || "");
  const [appliedSearch, setAppliedSearch] = useState(initialFilters.search || "");
  const [status, setStatus] = useState(initialFilters.status || "");
  const [priority, setPriority] = useState(initialFilters.priority || "");
  const [overdue, setOverdue] = useState(Boolean(initialFilters.overdue));
  const [page, setPage] = useState(1);
  const [refreshKey, setRefreshKey] = useState(0);
  const [selectedId, setSelectedId] = useState(initialGrievanceId || "");
  const [loading, setLoading] = useState(true);
  const [errorMessage, setErrorMessage] = useState("");

  useEffect(() => {
    if (selectedId) return undefined;
    let active = true;
    setLoading(true);
    managerService
      .grievances({
        page,
        limit: PAGE_SIZE,
        search: appliedSearch,
        status,
        priority,
        overdue: overdue ? "true" : "",
      })
      .then((result) => {
        if (!active) return;
        setGrievances(result.grievances || []);
        setPagination(result.pagination || null);
        setErrorMessage("");
      })
      .catch((error) => {
        if (active) setErrorMessage(error.message || "Could not load department grievances.");
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [page, appliedSearch, status, priority, overdue, refreshKey, selectedId]);

  function handleSearchSubmit(event) {
    event.preventDefault();
    setPage(1);
    setAppliedSearch(search.trim());
  }

  function clearFilters() {
    setSearch("");
    setAppliedSearch("");
    setStatus("");
    setPriority("");
    setOverdue(false);
    setPage(1);
  }

  if (selectedId) {
    return (
      <ManagerGrievanceDetail
        id={selectedId}
        onBack={() => {
          setSelectedId("");
          setRefreshKey((k) => k + 1);
        }}
        onChanged={onChanged}
      />
    );
  }

  return (
    <section className="manager-panel manager-grievances" aria-labelledby="manager-grievances-heading">
      <div className="manager-grievances__header">
        <div>
          <h2 id="manager-grievances-heading">Department Grievances</h2>
          <p className="manager-grievances__sub">
            Showing grievances assigned to your department. Click a reference number to review details or update status.
          </p>
        </div>
        <div className="manager-grievances__header-actions">
          <Button type="button" variant="secondary" onClick={onBackToDashboard}>
            <ArrowLeft size={16} aria-hidden="true" /> Back to Dashboard
          </Button>
        </div>
      </div>

      {errorMessage && <Alert title="Error">{errorMessage}</Alert>}

      <form className="manager-filter-bar" onSubmit={handleSearchSubmit}>
        <label className="manager-filter-bar__search">
          <span>Search</span>
          <div className="manager-filter-bar__input-wrap">
            <Search size={16} aria-hidden="true" />
            <input
              type="search"
              placeholder="Reference no., title, or description"
              value={search}
              onChange={(event) => setSearch(event.target.value)}
            />
          </div>
        </label>

        <label>
          <span>Status</span>
          <select
            value={status}
            onChange={(event) => {
              setStatus(event.target.value);
              setPage(1);
            }}
          >
            <option value="">All Statuses</option>
            {STATUSES.map((item) => (
              <option key={item} value={item}>
                {statusLabel(item)}
              </option>
            ))}
          </select>
        </label>

        <label>
          <span>Priority</span>
          <select
            value={priority}
            onChange={(event) => {
              setPriority(event.target.value);
              setPage(1);
            }}
          >
            <option value="">All Priorities</option>
            {PRIORITIES.map((item) => (
              <option key={item} value={item}>
                {priorityLabel(item)}
              </option>
            ))}
          </select>
        </label>

        <label className="manager-filter-bar__checkbox">
          <input
            type="checkbox"
            checked={overdue}
            onChange={(event) => {
              setOverdue(event.target.checked);
              setPage(1);
            }}
          />
          <span>Overdue only (7+ days)</span>
        </label>

        <div className="manager-filter-bar__actions">
          <Button type="submit">Apply</Button>
          {(appliedSearch || status || priority || overdue) && (
            <Button type="button" variant="secondary" onClick={clearFilters}>
              Clear
            </Button>
          )}
        </div>
      </form>

      {loading ? (
        <p className="manager-empty" role="status">Loading department grievances…</p>
      ) : grievances.length ? (
        <>
          <div className="manager-table-wrap">
            <table className="manager-table">
              <thead>
                <tr>
                  <th>Reference</th>
                  <th>Title</th>
                  <th>Category</th>
                  <th>Priority</th>
                  <th>Status</th>
                  <th>Submitted</th>
                  <th>Action</th>
                </tr>
              </thead>
              <tbody>
                {grievances.map((item) => (
                  <tr key={item._id}>
                    <td>
                      <button
                        type="button"
                        className="manager-link-btn"
                        onClick={() => setSelectedId(item._id)}
                      >
                        {item.referenceNumber}
                      </button>
                    </td>
                    <td className="manager-table__title">{item.title}</td>
                    <td>{item.category}</td>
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
                    <td>{formatDate(item.createdAt)}</td>
                    <td>
                      <button
                        type="button"
                        className="manager-link-btn"
                        onClick={() => setSelectedId(item._id)}
                      >
                        Review
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {pagination && pagination.totalPages > 1 && (
            <div className="citizen-pagination">
              <span>
                Page {pagination.page} of {pagination.totalPages} ({pagination.total} total)
              </span>
              <div>
                <Button
                  type="button"
                  variant="secondary"
                  disabled={pagination.page <= 1}
                  onClick={() => setPage((p) => Math.max(1, p - 1))}
                >
                  Previous
                </Button>
                <Button
                  type="button"
                  variant="secondary"
                  disabled={pagination.page >= pagination.totalPages}
                  onClick={() => setPage((p) => p + 1)}
                >
                  Next
                </Button>
              </div>
            </div>
          )}
        </>
      ) : (
        <div className="manager-empty">
          <p>No grievances match the selected filters in your department.</p>
          {(appliedSearch || status || priority || overdue) && (
            <button type="button" className="manager-link-btn" onClick={clearFilters}>
              Reset filters
            </button>
          )}
        </div>
      )}
    </section>
  );
}
