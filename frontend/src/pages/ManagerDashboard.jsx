import { useCallback, useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import {
  AlertTriangle,
  ArrowRight,
  BarChart3,
  CheckCircle2,
  Clock3,
  FileText,
  Play,
  RefreshCw,
  Search,
  UserCheck,
  UserRound,
} from "lucide-react";
import PortalLayout from "../components/layout/PortalLayout";
import Alert from "../components/ui/Alert";
import Button from "../components/ui/Button";
import AnnouncementsPanel from "../components/public/AnnouncementsPanel";
import { useAuth } from "../context/AuthContext";
import { managerService } from "../services/managerService";
import { statusLabel } from "../utils/grievanceRules";

const BREADCRUMB = [{ label: "Home", to: "/" }, { label: "Department Manager Dashboard" }];

const STAT_CARDS = [
  { key: "totalAssigned", label: "Total Assigned", icon: FileText, variant: "blue", filter: {} },
  { key: "pending", label: "Pending", icon: Clock3, variant: "amber", filter: { status: "assigned" } },
  { key: "underReview", label: "Under Review", icon: Search, variant: "navy", filter: { status: "under_review" } },
  { key: "inProgress", label: "In Progress", icon: Play, variant: "teal", filter: { status: "in_progress" } },
  { key: "resolved", label: "Resolved", icon: CheckCircle2, variant: "green", filter: { status: "resolved" } },
  { key: "overdue", label: "Open 7+ Days", icon: AlertTriangle, variant: "red", filter: { overdue: true } },
];

function formatRelativeTime(value) {
  if (!value) return "—";
  const diffMs = Date.now() - new Date(value).getTime();
  if (Number.isNaN(diffMs) || diffMs < 0) return "Just now";
  const mins = Math.floor(diffMs / 60000);
  if (mins < 1) return "Just now";
  if (mins < 60) return `${mins}m ago`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return `${hours}h ago`;
  const days = Math.floor(hours / 24);
  if (days < 30) return `${days}d ago`;
  return new Date(value).toLocaleDateString(undefined, { day: "2-digit", month: "short", year: "numeric" });
}

function activityDescription(item) {
  if (item.details) return item.details;
  if (item.action === "created") return "New grievance submitted";
  if (item.newStatus) return `Moved to ${statusLabel(item.newStatus)}`;
  return "Grievance updated";
}

function PerformanceDonut({ resolved, inProgress, pending, loading }) {
  const total = resolved + inProgress + pending;
  const resolvedPct = total > 0 ? Math.round((resolved / total) * 100) : 0;
  const radius = 44;
  const circumference = 2 * Math.PI * radius;

  const segments = [
    { key: "resolved", label: "Resolved", value: resolved, color: "#2b8a61" },
    { key: "inProgress", label: "In Progress", value: inProgress, color: "#2d74c4" },
    { key: "pending", label: "Pending", value: pending, color: "#e09124" },
  ];

  let offset = 0;
  const arcs = segments.map((seg) => {
    const length = total > 0 ? (seg.value / total) * circumference : 0;
    const arc = { ...seg, length, offset };
    offset += length;
    return arc;
  });

  return (
    <div className="manager-chart">
      <div className="manager-chart__ring-wrap">
        <svg
          className="manager-chart__svg"
          viewBox="0 0 120 120"
          role="img"
          aria-label={
            total > 0
              ? `Department performance: ${resolvedPct}% resolved (${resolved} resolved, ${inProgress} in progress, ${pending} pending)`
              : "Department performance: no grievance data yet"
          }
        >
          <circle
            cx="60"
            cy="60"
            r={radius}
            fill="none"
            stroke="#e6ecf3"
            strokeWidth="16"
          />
          {total > 0 &&
            arcs.map(
              (arc) =>
                arc.length > 0 && (
                  <circle
                    key={arc.key}
                    cx="60"
                    cy="60"
                    r={radius}
                    fill="none"
                    stroke={arc.color}
                    strokeWidth="16"
                    strokeDasharray={`${arc.length} ${circumference - arc.length}`}
                    strokeDashoffset={-arc.offset}
                    transform="rotate(-90 60 60)"
                  />
                )
            )}
        </svg>
        <div className="manager-chart__center">
          <strong>{loading && total === 0 ? "—" : `${resolvedPct}%`}</strong>
          <span>Resolved</span>
        </div>
      </div>

      <ul className="manager-chart__legend">
        {segments.map((seg) => (
          <li key={seg.key}>
            <span className="manager-chart__dot" style={{ backgroundColor: seg.color }} aria-hidden="true" />
            <span className="manager-chart__legend-label">{seg.label}</span>
            <strong className="manager-chart__legend-count">{seg.value}</strong>
          </li>
        ))}
      </ul>
    </div>
  );
}

export default function ManagerDashboard() {
  const { user, logout } = useAuth();
  const navigate = useNavigate();
  const [dashboard, setDashboard] = useState(null);
  const [loading, setLoading] = useState(true);
  const [errorMessage, setErrorMessage] = useState("");
  const [actionNotice, setActionNotice] = useState("");

  const loadDashboard = useCallback(async () => {
    setLoading(true);
    try {
      const data = await managerService.dashboard();
      setDashboard(data);
      setErrorMessage("");
    } catch (error) {
      setErrorMessage(error.message || "Could not load department dashboard.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadDashboard();
  }, [loadDashboard]);

  function openGrievances(filters = {}, grievanceId = "") {
    setActionNotice("");
    if (grievanceId) {
      navigate(`/manager/grievances/${encodeURIComponent(grievanceId)}`);
      return;
    }
    const params = new URLSearchParams();
    Object.entries(filters).forEach(([key, value]) => {
      if (value !== undefined && value !== null && value !== "") params.set(key, String(value));
    });
    const qs = params.toString();
    navigate(qs ? `/manager/grievances?${qs}` : "/manager/grievances");
  }

  const stats = dashboard?.stats || {
    totalAssigned: 0,
    pending: 0,
    underReview: 0,
    inProgress: 0,
    resolved: 0,
    overdue: 0,
    urgent: 0,
  };
  const department = dashboard?.department;
  const hasDepartment = dashboard ? dashboard.hasDepartment : true;
  const recentActivity = dashboard?.recentActivity || [];
  const pendingChartTotal = (stats.pending || 0) + (stats.underReview || 0);

  return (
    <PortalLayout title="Department Manager Dashboard" breadcrumb={BREADCRUMB}>
      <div className="manager-dashboard">
        <section className="manager-welcome" aria-labelledby="manager-welcome-title">
          <span className="manager-welcome__avatar" aria-hidden="true">
            <UserRound size={24} />
          </span>
          <div className="manager-welcome__text">
            <h1 id="manager-welcome-title">Welcome back, Department Manager.</h1>
            <p>
              {user?.name || "Department Manager"}
              {user?.email ? ` (${user.email})` : ""}
            </p>
          </div>
          <div className="manager-welcome__meta">
            {department ? (
              <span className="manager-dept-pill" title={department.description || department.name}>
                {department.name}
                {department.code ? ` (${department.code})` : ""}
              </span>
            ) : !loading && !hasDepartment ? (
              <span className="manager-dept-pill manager-dept-pill--warn">No Department Assigned</span>
            ) : null}
            <div className="manager-welcome__actions">
              <Button type="button" variant="secondary" onClick={loadDashboard} disabled={loading}>
                <RefreshCw size={15} aria-hidden="true" /> {loading ? "Refreshing…" : "Refresh"}
              </Button>
              <Button type="button" variant="secondary" onClick={logout}>
                Sign Out
              </Button>
            </div>
          </div>
        </section>

        {errorMessage && (
          <Alert title="Dashboard unavailable">
            <div className="manager-error-row">
              <span>{errorMessage}</span>
              <button type="button" className="manager-link-btn" onClick={loadDashboard}>
                Try again
              </button>
            </div>
          </Alert>
        )}

        {!loading && dashboard && !hasDepartment && (
          <Alert title="Department assignment required">
            Your account is not currently assigned to a department. Contact an administrator to associate your
            manager account with a department before reviewing grievances.
          </Alert>
        )}

        <AnnouncementsPanel />

        <>
            <section className="manager-stats" aria-label="Department grievance statistics" aria-busy={loading}>
              {STAT_CARDS.map(({ key, label, icon: Icon, variant, filter }) => (
                <button
                  type="button"
                  key={key}
                  className={`manager-stat-card manager-stat-card--${variant}`}
                  onClick={() => openGrievances(filter)}
                  title={`View ${label.toLowerCase()} grievances`}
                >
                  <span className="manager-stat-card__icon" aria-hidden="true">
                    <Icon size={20} />
                  </span>
                  <strong className="manager-stat-card__value">
                    {loading && !dashboard ? "—" : stats[key] ?? 0}
                  </strong>
                  <span className="manager-stat-card__label">
                    {label}
                    {key === "overdue" ? ` (${dashboard?.overdueThresholdDays ?? 7}+ days; age indicator only)` : ""}
                  </span>
                </button>
              ))}
            </section>

            <div className="manager-grid">
              <section className="manager-panel" aria-labelledby="dept-performance-title">
                <h2 id="dept-performance-title">Department Performance Summary</h2>
                <PerformanceDonut
                  resolved={stats.resolved || 0}
                  inProgress={stats.inProgress || 0}
                  pending={pendingChartTotal}
                  loading={loading && !dashboard}
                />
                {!loading && stats.totalAssigned === 0 && (
                  <p className="manager-panel__hint">No grievances assigned to your department yet.</p>
                )}
              </section>

              <section className="manager-panel" aria-labelledby="recent-activity-title">
                <div className="manager-panel__head">
                  <h2 id="recent-activity-title">Recent Grievance Activity</h2>
                  <button type="button" className="manager-link-btn" onClick={() => openGrievances({})}>
                    View All
                  </button>
                </div>

                {loading && !dashboard ? (
                  <p className="manager-empty" role="status">Loading recent activity…</p>
                ) : recentActivity.length ? (
                  <ul className="manager-activity-list">
                    {recentActivity.map((item) => {
                      const grievance = item.grievanceId;
                      return (
                        <li key={item._id} className="manager-activity-item">
                          <button
                            type="button"
                            className="manager-activity-item__ref"
                            onClick={() => grievance?._id && openGrievances({}, grievance._id)}
                            disabled={!grievance?._id}
                          >
                            {grievance?.referenceNumber || "GRV"}
                          </button>
                          <div className="manager-activity-item__body">
                            <strong>{grievance?.title || "Grievance update"}</strong>
                            <span>{activityDescription(item)}</span>
                          </div>
                          <time
                            className="manager-activity-item__time"
                            dateTime={item.createdAt}
                            title={item.createdAt ? new Date(item.createdAt).toLocaleString() : ""}
                          >
                            {formatRelativeTime(item.createdAt)}
                          </time>
                        </li>
                      );
                    })}
                  </ul>
                ) : (
                  <p className="manager-empty">No recent activity recorded for your department yet.</p>
                )}
              </section>

              <section className="manager-panel" aria-labelledby="quick-actions-title">
                <h2 id="quick-actions-title">Quick Actions</h2>
                <div className="manager-quick-actions">
                  <button
                    type="button"
                    className="manager-quick-action"
                    onClick={() => openGrievances({})}
                  >
                    <span className="manager-quick-action__icon" aria-hidden="true">
                      <FileText size={19} />
                    </span>
                    <span className="manager-quick-action__text">
                      <strong>View Department Grievances</strong>
                      <small>Review and update assigned cases</small>
                    </span>
                  </button>

                  <button
                    type="button"
                    className="manager-quick-action"
                    onClick={() => navigate("/manager/progress")}
                  >
                    <span className="manager-quick-action__icon" aria-hidden="true">
                      <Clock3 size={19} />
                    </span>
                    <span className="manager-quick-action__text">
                      <strong>Grievance Progress Monitoring</strong>
                      <small>Track department status &amp; updates</small>
                    </span>
                  </button>

                  <button
                    type="button"
                    className="manager-quick-action"
                    onClick={() => navigate("/manager/officers")}
                  >
                    <span className="manager-quick-action__icon" aria-hidden="true">
                      <UserCheck size={19} />
                    </span>
                    <span className="manager-quick-action__text">
                      <strong>Officer Management &amp; Work Distribution</strong>
                      <small>Officer workloads, assign &amp; reassign grievances</small>
                    </span>
                  </button>

                  <button
                    type="button"
                    className="manager-quick-action"
                    onClick={() => navigate("/manager/escalations")}
                  >
                    <span className="manager-quick-action__icon" aria-hidden="true">
                      <AlertTriangle size={19} />
                    </span>
                    <span className="manager-quick-action__text">
                      <strong>Escalation Management</strong>
                      <small>Escalate cases &amp; view escalation history</small>
                    </span>
                  </button>

                  <button
                    type="button"
                    className="manager-quick-action"
                    onClick={() => navigate("/manager/reports")}
                  >
                    <span className="manager-quick-action__icon" aria-hidden="true">
                      <BarChart3 size={19} />
                    </span>
                    <span className="manager-quick-action__text">
                      <strong>Generate Report</strong>
                      <small>Department analytics &amp; CSV export</small>
                    </span>
                  </button>
                </div>

                {actionNotice && (
                  <p className="manager-action-notice" role="status">
                    {actionNotice}
                  </p>
                )}
              </section>
            </div>

            {stats.urgent > 0 ? (
              <section className="manager-urgent-banner" aria-live="polite">
                <div className="manager-urgent-banner__msg">
                  <AlertTriangle size={20} aria-hidden="true" />
                  <span>
                    <strong>
                      {stats.urgent} urgent grievance{stats.urgent === 1 ? "" : "s"}
                    </strong>{" "}
                    require attention.
                  </span>
                </div>
                <button
                  type="button"
                  className="manager-urgent-banner__link"
                  onClick={() => openGrievances({ priority: "urgent" })}
                >
                  View All <ArrowRight size={15} aria-hidden="true" />
                </button>
              </section>
            ) : (
              !loading &&
              dashboard && (
                <section className="manager-urgent-banner manager-urgent-banner--neutral" aria-live="polite">
                  <div className="manager-urgent-banner__msg">
                    <CheckCircle2 size={18} aria-hidden="true" />
                    <span>No urgent grievances currently require attention.</span>
                  </div>
                </section>
              )
            )}
          </>
      </div>
    </PortalLayout>
  );
}
