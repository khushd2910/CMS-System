import { useCallback, useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { ArrowLeft, CheckCircle2, ClipboardList, RefreshCw, Search, UserCheck, Users } from "lucide-react";
import PortalLayout from "../../components/layout/PortalLayout";
import Alert from "../../components/ui/Alert";
import Button from "../../components/ui/Button";
import OfficerDetailsDialog from "../../components/manager/OfficerDetailsDialog";
import OfficerWorkDialog from "../../components/manager/OfficerWorkDialog";
import { managerService } from "../../services/managerService";
import { availabilityLabel, coverageWidth, workloadCaption } from "../../utils/officerWork";

const PAGE_SIZE = 10;
const BREADCRUMB = [
  { label: "Home", to: "/" },
  { label: "Manager Dashboard", to: "/manager/dashboard" },
  { label: "Officer Management & Work Distribution" },
];

// Department Manager > Officer Management & Work Distribution (wireframe page 5).
// Everything shown here is read from the server for the signed-in manager's own department only.
export default function ManagerOfficers() {
  const navigate = useNavigate();

  const [dashboard, setDashboard] = useState(null);
  const [officers, setOfficers] = useState([]);
  const [summary, setSummary] = useState(null);
  const [pagination, setPagination] = useState(null);
  const [searchDraft, setSearchDraft] = useState("");
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(true);
  const [errorMessage, setErrorMessage] = useState("");

  const [workload, setWorkload] = useState(null);
  const [workloadError, setWorkloadError] = useState("");

  const [detailsId, setDetailsId] = useState("");
  const [workMode, setWorkMode] = useState(""); // "" | "assign" | "reassign"
  const [notice, setNotice] = useState("");

  useEffect(() => {
    let active = true;
    managerService
      .dashboard()
      .then((data) => { if (active) setDashboard(data); })
      .catch(() => { /* the lists below show their own errors */ });
    return () => { active = false; };
  }, []);

  const loadOfficers = useCallback(async () => {
    setLoading(true);
    setErrorMessage("");
    try {
      const result = await managerService.officers({ search, page, limit: PAGE_SIZE });
      setOfficers(result.officers || []);
      setSummary(result.summary || null);
      setPagination(result.pagination || null);
    } catch (error) {
      setErrorMessage(error.message || "Could not load officers.");
    } finally {
      setLoading(false);
    }
  }, [search, page]);

  const loadWorkload = useCallback(async () => {
    setWorkloadError("");
    try {
      const result = await managerService.officerWorkload();
      setWorkload(result.workload || null);
    } catch (error) {
      setWorkloadError(error.message || "Could not load the workload summary.");
    }
  }, []);

  useEffect(() => { loadOfficers(); }, [loadOfficers]);
  useEffect(() => { loadWorkload(); }, [loadWorkload]);

  function submitSearch(event) {
    event.preventDefault();
    setPage(1);
    setSearch(searchDraft.trim());
  }

  function resetSearch() {
    setSearchDraft("");
    setSearch("");
    setPage(1);
  }

  function refreshAll() {
    loadOfficers();
    loadWorkload();
  }

  function handleWorkDone(message) {
    setWorkMode("");
    setNotice(message);
    refreshAll();
  }

  const department = dashboard?.department;
  const noDepartment = dashboard && dashboard.hasDepartment === false;
  const totalPages = pagination?.totalPages || 1;
  const cards = [
    { key: "total", label: "Total Officers", value: summary?.totalOfficers, icon: Users, variant: "blue" },
    { key: "active", label: "Active Officers", value: summary?.activeOfficers, icon: CheckCircle2, variant: "green" },
    { key: "handling", label: "Handling Cases", value: summary?.handlingCases, icon: UserCheck, variant: "navy" },
  ];

  return (
    <PortalLayout title="Officer Management & Work Distribution" breadcrumb={BREADCRUMB}>
      <div className="manager-dashboard">
        <section className="manager-panel mo-page" aria-labelledby="mo-heading">
          <div className="manager-grievances__header">
            <div>
              <h1 className="manager-page-title" id="mo-heading">Officer Management &amp; Work Distribution</h1>
              <p className="manager-grievances__sub">
                Monitor officer workloads and assign grievances within your department
                {department?.name ? ` (${department.name})` : ""}.
              </p>
            </div>
            <div className="manager-grievances__header-actions">
              <Button type="button" variant="secondary" onClick={refreshAll} disabled={loading}>
                <RefreshCw size={16} aria-hidden="true" /> Refresh
              </Button>
              <Button type="button" variant="secondary" onClick={() => navigate("/manager/grievances")}>
                <ClipboardList size={16} aria-hidden="true" /> Department Grievances
              </Button>
              <Button type="button" variant="secondary" onClick={() => navigate("/manager/dashboard")}>
                <ArrowLeft size={16} aria-hidden="true" /> Dashboard
              </Button>
            </div>
          </div>

          {noDepartment && (
            <Alert title="Department assignment required">
              Your manager account is not assigned to a department. Contact an administrator before managing officers.
            </Alert>
          )}
          {notice && (
            <p className="mo-notice" role="status">
              {notice}{" "}
              <button type="button" className="manager-link-btn" onClick={() => setNotice("")}>Dismiss</button>
            </p>
          )}

          <div className="mo-cards" aria-label="Officer summary" aria-busy={loading}>
            {cards.map(({ key, label, value, icon: Icon, variant }) => (
              <div key={key} className={`mo-card mo-card--${variant}`}>
                <span className="mo-card__icon" aria-hidden="true"><Icon size={22} /></span>
                <span className="mo-card__text">
                  <strong>{summary ? value ?? 0 : "—"}</strong>
                  <span>{label}</span>
                </span>
              </div>
            ))}
          </div>

          <h2 className="mo-heading">Department Officers</h2>

          {errorMessage && (
            <Alert title="Could not load officers">
              <div className="manager-error-row">
                <span>{errorMessage}</span>
                <button type="button" className="manager-link-btn" onClick={loadOfficers}>Try again</button>
              </div>
            </Alert>
          )}

          <form className="manager-search-row" onSubmit={submitSearch} role="search" aria-label="Search officers">
            <div className="manager-search-row__input-wrap">
              <Search size={17} aria-hidden="true" />
              <label className="visually-hidden" htmlFor="mo-search">Search by Officer ID, name or contact number</label>
              <input
                id="mo-search"
                type="search"
                placeholder="Search by Officer ID, name or contact number…"
                value={searchDraft}
                maxLength={100}
                onChange={(event) => setSearchDraft(event.target.value)}
              />
            </div>
            <Button type="submit">Search</Button>
            {search && <Button type="button" variant="secondary" onClick={resetSearch}>Reset</Button>}
          </form>

          {loading ? (
            <p className="manager-empty" role="status">Loading officers…</p>
          ) : officers.length ? (
            <>
              <div className="manager-table-wrap">
                <table className="manager-table mo-table">
                  <thead>
                    <tr>
                      <th scope="col">Officer ID</th>
                      <th scope="col">Name</th>
                      <th scope="col">Contact</th>
                      <th scope="col">Designation</th>
                      <th scope="col">Active Cases</th>
                      <th scope="col">Completed Cases</th>
                      <th scope="col">Availability</th>
                      <th scope="col">Action</th>
                    </tr>
                  </thead>
                  <tbody>
                    {officers.map((officer) => (
                      <tr key={officer.id}>
                        <td className="mo-table__id" data-label="Officer ID">{officer.officerId}</td>
                        <td data-label="Name">{officer.name}</td>
                        <td data-label="Contact">{officer.contactNumber || "—"}</td>
                        <td data-label="Designation">{officer.designation}</td>
                        <td className="mo-table__num" data-label="Active Cases">{officer.activeCases}</td>
                        <td className="mo-table__num" data-label="Completed Cases">{officer.completedCases}</td>
                        <td data-label="Availability">
                          <span className={`mo-pill mo-pill--${officer.availability}`}>{availabilityLabel(officer.availability)}</span>
                        </td>
                        <td data-label="Action">
                          <button type="button" className="mo-view-btn" onClick={() => setDetailsId(officer.id)}>
                            View Details<span className="visually-hidden"> for {officer.name}</span>
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              {pagination && (
                <div className="citizen-pagination">
                  <span>
                    Showing page {pagination.page} of {totalPages} ({pagination.total} officer{pagination.total === 1 ? "" : "s"})
                  </span>
                  {totalPages > 1 && (
                    <div className="manager-pagination-pages">
                      <Button type="button" variant="secondary" disabled={page <= 1} onClick={() => setPage(page - 1)}>Previous</Button>
                      <Button type="button" variant="secondary" disabled={page >= totalPages} onClick={() => setPage(page + 1)}>Next</Button>
                    </div>
                  )}
                </div>
              )}
            </>
          ) : !errorMessage ? (
            <div className="manager-empty">
              <p>
                {search
                  ? "No officer in your department matches your search."
                  : "No officers are registered for your department yet. Officer records are added by an administrator."}
              </p>
              {search && <button type="button" className="manager-link-btn" onClick={resetSearch}>Reset search</button>}
            </div>
          ) : null}

          <section className="mo-workload" aria-labelledby="mo-workload-title">
            <div className="mo-workload__main">
              <h2 id="mo-workload-title" className="mo-heading">Officer Workload Summary</h2>
              {workloadError ? (
                <Alert title="Workload summary unavailable">
                  <div className="manager-error-row">
                    <span>{workloadError}</span>
                    <button type="button" className="manager-link-btn" onClick={loadWorkload}>Try again</button>
                  </div>
                </Alert>
              ) : !workload ? (
                <p className="manager-empty" role="status">Loading workload summary…</p>
              ) : (
                <>
                  <div
                    className="mo-bar"
                    role="progressbar"
                    aria-label="Share of open grievances that have an officer"
                    aria-valuemin={0}
                    aria-valuemax={100}
                    aria-valuenow={workload.openGrievances ? workload.assignedPercent ?? 0 : undefined}
                    aria-valuetext={workloadCaption(workload)}
                  >
                    <span className="mo-bar__fill" style={{ width: `${coverageWidth(workload)}%` }} />
                  </div>
                  <p className="mo-workload__caption">{workloadCaption(workload)}</p>
                  {workload.unassigned > 0 && (
                    <p className="mo-workload__caption">{workload.unassigned} open grievance{workload.unassigned === 1 ? "" : "s"} still waiting for an officer.</p>
                  )}
                  {workload.officers.length ? (
                    <ul className="mo-officer-bars" aria-label="Active cases per officer">
                      {workload.officers.map((item) => (
                        <li key={item.id}>
                          <span className="mo-officer-bars__name">{item.officerId} · {item.name}</span>
                          <span className="mo-officer-bars__track" aria-hidden="true">
                            <span className="mo-officer-bars__fill" style={{ width: `${item.shareOfHandling ?? 0}%` }} />
                          </span>
                          <span className="mo-officer-bars__count">
                            {item.activeCases} active · {item.completedCases} completed
                            {item.status === "inactive" ? " · Inactive" : ""}
                          </span>
                        </li>
                      ))}
                    </ul>
                  ) : null}
                </>
              )}
            </div>
            <div className="mo-workload__actions">
              <Button type="button" onClick={() => { setNotice(""); setWorkMode("assign"); }}>Assign Grievance to Officer</Button>
              <Button type="button" onClick={() => { setNotice(""); setWorkMode("reassign"); }}>Reassign Work</Button>
            </div>
          </section>
        </section>
      </div>

      {detailsId && <OfficerDetailsDialog officerRecordId={detailsId} onClose={() => setDetailsId("")} />}
      {workMode && <OfficerWorkDialog key={workMode} mode={workMode} onClose={() => setWorkMode("")} onDone={handleWorkDone} />}
    </PortalLayout>
  );
}
