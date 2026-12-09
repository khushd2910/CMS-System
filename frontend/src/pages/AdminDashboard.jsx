import { lazy, Suspense, useCallback, useEffect, useRef, useState } from "react";
import {
  Activity,
  AlertTriangle,
  BarChart3,
  Building2,
  CheckCircle2,
  ChevronDown,
  ClipboardList,
  Clock3,
  FileText,
  LayoutDashboard,
  LogOut,
  Megaphone,
  MessageSquareText,
  ScrollText,
  Users,
  RotateCcw,
} from "lucide-react";
import { useSearchParams } from "react-router-dom";
import PortalLayout from "../components/layout/PortalLayout";
import Alert from "../components/ui/Alert";
const AdminActivityLogs = lazy(() => import("./admin/AdminActivityLogs"));
const AdminAnnouncements = lazy(() => import("./admin/AdminAnnouncements"));
const AdminContactMessages = lazy(() => import("./admin/AdminContactMessages"));
const AdminDepartments = lazy(() => import("./admin/AdminDepartments"));
const AdminEscalations = lazy(() => import("./admin/AdminEscalations"));
const AdminGrievances = lazy(() => import("./admin/AdminGrievances"));
const AdminManagers = lazy(() => import("./admin/AdminManagers"));
const AdminReports = lazy(() => import("./admin/AdminReports"));
import { useAuth } from "../context/AuthContext";
import { adminService } from "../services/adminService";

const SECTIONS = [
  { id: "overview", label: "Overview", icon: LayoutDashboard },
  { id: "grievances", label: "Grievances", icon: ClipboardList },
  { id: "escalations", label: "Escalations", icon: AlertTriangle },
  { id: "departments", label: "Department Management", icon: Building2 },
  { id: "managers", label: "Department Managers", icon: Users },
  { id: "reports", label: "Reports", icon: BarChart3 },
  { id: "announcements", label: "Announcements", icon: Megaphone },
  { id: "contact-messages", label: "Contact Messages", icon: MessageSquareText },
  { id: "activity", label: "Activity Logs", icon: ScrollText },
];

const NAV_ITEMS = [
  { key: "totalGrievances", label: "Total Grievances", icon: FileText, variant: "blue" },
  { key: "pendingGrievances", label: "Pending", icon: Clock3, variant: "gold" },
  { key: "inReviewGrievances", label: "In Review", icon: Activity, variant: "navy" },
  { key: "inProgressGrievances", label: "In Progress", icon: ClipboardList, variant: "teal" },
  { key: "resolvedGrievances", label: "Resolved", icon: CheckCircle2, variant: "green" },
  { key: "rejectedGrievances", label: "Rejected", icon: AlertTriangle, variant: "navy" },
  { key: "withdrawnGrievances", label: "Withdrawn", icon: RotateCcw, variant: "gold" },
  { key: "overdueGrievances", label: "Open 7+ Days", icon: AlertTriangle, variant: "red" },
];


function activityText(activity) {
  if (activity.details) return activity.details;
  if (activity.newStatus) return `Status changed to ${activity.newStatus.replaceAll("_", " ")}`;
  return activity.action?.replaceAll("_", " ") || "Grievance updated";
}

function formatDate(value) {
  return value ? new Date(value).toLocaleString() : "—";
}

function Overview({ summary, loading, onNavigate, onRefresh }) {
  const stats = summary?.stats;
  const departments = summary?.departmentSummary || [];
  const maxDepartmentCount = Math.max(1, ...departments.map((department) => department.grievanceCount || 0));
  const activity = summary?.recentActivity || [];
  const alerts = summary?.escalationAlerts || [];
  const overdueCases = summary?.overdueCases || [];

  return (
    <>
      <div className="admin-welcome">
        <span className="admin-welcome__avatar" aria-hidden="true"><Users size={24} /></span>
        <div>
          <h1>Welcome back, {summary?.adminName || "Administrator"}.</h1>
          <p>Here is the current service delivery overview for {summary?.generatedAt
            ? new Date(summary.generatedAt).toLocaleDateString()
            : "today"}.</p>
        </div>
        <button type="button" className="admin-text-button" onClick={onRefresh} disabled={loading}>
          <RotateCcw size={15} aria-hidden="true" /> {loading ? "Updating…" : "Refresh"}
        </button>
      </div>

      <section className="admin-metric-grid" aria-label="Grievance statistics">
        {NAV_ITEMS.map(({ key, label, icon: Icon, variant }) => (
          <article className={`admin-metric admin-metric--${variant}`} key={key}>
            <span className="admin-metric__icon"><Icon size={20} aria-hidden="true" /></span>
            <strong className="admin-metric__value">{stats?.[key] ?? "—"}</strong>
            <span className="admin-metric__label">{key === "overdueGrievances" ? `Open ${summary?.overdueThresholdDays ?? 7}+ Days` : label}</span>
          </article>
        ))}
      </section>

      <section className="admin-people-summary" aria-label="Portal totals">
        <div><Users size={18} aria-hidden="true" /><strong>{stats?.citizens ?? "—"}</strong><span>Citizens</span></div>
        <div><Building2 size={18} aria-hidden="true" /><strong>{stats?.departments ?? "—"}</strong><span>Departments</span></div>
        <div><Users size={18} aria-hidden="true" /><strong>{stats?.managers ?? "—"}</strong><span>Department Managers</span></div>
        <div><Clock3 size={18} aria-hidden="true" /><span>Age indicator only; no approved SLA is configured ({summary?.overdueThresholdDays ?? 7}+ days)</span></div>
      </section>

      <div className="admin-overview-grid">
        <section className="admin-panel admin-chart-panel" aria-labelledby="department-chart-title">
          <div className="admin-panel__heading">
            <div>
              <p className="admin-eyebrow">Workload</p>
              <h2 id="department-chart-title">Department-wise Grievance Summary</h2>
            </div>
            <button type="button" className="admin-text-button" onClick={() => onNavigate("departments")}>Manage departments</button>
          </div>
          {departments.length ? (
            <div className="admin-bar-chart" role="img" aria-label="Grievance totals by department">
              {departments.slice(0, 7).map((department) => {
                const count = department.grievanceCount || 0;
                return (
                  <div className="admin-bar-chart__item" key={department._id}>
                    <span className="admin-bar-chart__count">{count}</span>
                    <div className="admin-bar-chart__track">
                      <span style={{ height: `${Math.max(count ? 8 : 2, (count / maxDepartmentCount) * 100)}%` }} />
                    </div>
                    <span className="admin-bar-chart__label" title={department.name}>{department.name}</span>
                  </div>
                );
              })}
            </div>
          ) : <p className="admin-empty">No department data is available yet.</p>}
        </section>

        <section className="admin-panel admin-activity-panel" aria-labelledby="recent-activity-title">
          <div className="admin-panel__heading">
            <div>
              <p className="admin-eyebrow">Latest updates</p>
              <h2 id="recent-activity-title">Recent Grievance Activity</h2>
            </div>
            <button type="button" className="admin-text-button" onClick={() => onNavigate("grievances")}>View all</button>
          </div>
          {activity.length ? (
            <ul className="admin-activity-list">
              {activity.map((item) => (
                <li key={item._id}>
                  <span className="admin-activity-list__dot" aria-hidden="true" />
                  <div>
                    <strong>{item.grievanceId?.referenceNumber || "Grievance"}</strong>
                    <p>{activityText(item)}</p>
                    <span>{item.changedBy?.name || "Portal user"} · {formatDate(item.createdAt)}</span>
                  </div>
                </li>
              ))}
            </ul>
          ) : <p className="admin-empty">Activity will appear when grievances are updated.</p>}
        </section>
      </div>

      <div className="admin-overview-bottom">
        <section className={`admin-alert-strip ${alerts.length ? "admin-alert-strip--urgent" : ""}`} aria-live="polite">
          <AlertTriangle size={20} aria-hidden="true" />
          <p><strong>Urgent Cases:</strong> {stats?.escalationAlerts ?? 0} open grievance(s) marked Urgent priority require attention.</p>
          <button type="button" className="admin-text-button" onClick={() => onNavigate("grievances", { priority: "urgent", open: true })}>Review urgent cases</button>
        </section>
        <section className="admin-panel admin-quick-actions" aria-labelledby="quick-actions-title">
          <h2 id="quick-actions-title">Quick Actions</h2>
          <button type="button" onClick={() => onNavigate("grievances")}><ClipboardList size={18} /> View / assign grievances</button>
          <button type="button" onClick={() => onNavigate("departments")}><Building2 size={18} /> Manage departments</button>
          <button type="button" onClick={() => onNavigate("managers")}><Users size={18} /> Manage department managers</button>
          <button type="button" onClick={() => onNavigate("reports")}><BarChart3 size={18} /> View reports</button>
        </section>
        {alerts.length > 0 && (
          <section className="admin-panel admin-alert-list" aria-labelledby="urgent-list-title">
            <h2 id="urgent-list-title">Urgent open cases</h2>
            {alerts.map((item) => (
              <button type="button" key={item._id} onClick={() => onNavigate("grievances", { priority: "urgent", open: true })}>
                <strong>{item.referenceNumber}</strong>
                <span>{item.title}</span>
                <small>{item.departmentId?.name || "Unassigned"} · {item.status.replaceAll("_", " ")}</small>
              </button>
            ))}
          </section>
        )}
        {overdueCases.length > 0 && (
          <section className="admin-panel admin-alert-list" aria-labelledby="overdue-list-title">
            <h2 id="overdue-list-title">Open {summary?.overdueThresholdDays ?? 7}+ days (attention list)</h2>
            {overdueCases.map((item) => (
              <button type="button" key={item._id} onClick={() => onNavigate("grievances", { overdue: true })}>
                <strong>{item.referenceNumber}</strong>
                <span>{item.title}</span>
                <small>{item.departmentId?.name || "Unassigned"} · {item.status.replaceAll("_", " ")} · open since {new Date(item.createdAt).toLocaleDateString()}</small>
              </button>
            ))}
          </section>
        )}
      </div>
    </>
  );
}

export default function AdminDashboard() {
  const { user, logout } = useAuth();
  const [searchParams, setSearchParams] = useSearchParams();
  const requestedSection = searchParams.get("section");
  const initialSection = SECTIONS.some((section) => section.id === requestedSection) ? requestedSection : "overview";
  const [activeSection, setActiveSection] = useState(initialSection);
  const [summary, setSummary] = useState(null);
  const [grievanceFilters, setGrievanceFilters] = useState(null);
  const [loading, setLoading] = useState(true);
  const [errorMessage, setErrorMessage] = useState("");
  // Small screens only: whether the list of sections is expanded.
  const [menuOpen, setMenuOpen] = useState(false);
  const sidebarRef = useRef(null);
  const menuToggleRef = useRef(null);
  const dashboardAbortRef = useRef(null);
  const activeLabel = SECTIONS.find((section) => section.id === activeSection)?.label || "Menu";
  const ActiveIcon = SECTIONS.find((section) => section.id === activeSection)?.icon || LayoutDashboard;

  useEffect(() => {
    const section = searchParams.get("section");
    if (SECTIONS.some((item) => item.id === section)) setActiveSection(section);
    else setActiveSection("overview");
  }, [searchParams]);

  // Choose a section. On small screens this also folds the list away and puts
  // focus back on the toggle button, so keyboard users do not lose their place.
  function chooseSection(id, filters) {
    // filters (optional) pre-fill the Grievances list, e.g. { priority: "urgent", open: true }.
    setGrievanceFilters(filters && id === "grievances" ? { ...filters, key: Date.now() } : null);
    setActiveSection(id);
    setSearchParams({ section: id }, { replace: false });
    if (menuOpen) {
      setMenuOpen(false);
      menuToggleRef.current?.focus();
    }
  }

  // While the small-screen list is open: Esc closes it, and so does a click outside.
  useEffect(() => {
    if (!menuOpen) return undefined;
    function handleKeyDown(event) {
      if (event.key === "Escape") {
        setMenuOpen(false);
        menuToggleRef.current?.focus();
      }
    }
    function handlePointerDown(event) {
      if (!sidebarRef.current?.contains(event.target)) setMenuOpen(false);
    }
    document.addEventListener("keydown", handleKeyDown);
    document.addEventListener("pointerdown", handlePointerDown);
    return () => {
      document.removeEventListener("keydown", handleKeyDown);
      document.removeEventListener("pointerdown", handlePointerDown);
    };
  }, [menuOpen]);

  const loadDashboard = useCallback(async () => {
    dashboardAbortRef.current?.abort();
    const controller = new AbortController();
    dashboardAbortRef.current = controller;
    setLoading(true);
    try {
      setSummary(await adminService.dashboard(controller.signal));
      setErrorMessage("");
    } catch (error) {
      if (controller.signal.aborted) return;
      setErrorMessage(error.message || "Could not load dashboard data.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadDashboard();
  }, [loadDashboard]);

  return (
    <PortalLayout title="Admin Dashboard">
      <div className="admin-dashboard">
        <aside ref={sidebarRef} className="admin-sidebar" aria-label="Administrator menu">
          <div className="admin-sidebar__identity">
            <span className="admin-sidebar__avatar" aria-hidden="true"><Users size={23} /></span>
            <div><strong>{user?.name || "Administrator"}</strong><span>System Administrator</span></div>
          </div>
          {/* Shown on small screens only: one button that opens the list of sections. */}
          <button
            ref={menuToggleRef}
            type="button"
            className="admin-sidebar__toggle"
            aria-expanded={menuOpen}
            aria-controls="admin-sections-nav"
            onClick={() => setMenuOpen((current) => !current)}
          >
            <ActiveIcon size={18} aria-hidden="true" />
            <span className="admin-sidebar__toggle-text">
              <small>Section</small>
              <strong>{activeLabel}</strong>
            </span>
            <ChevronDown size={18} className="admin-sidebar__chevron" aria-hidden="true" />
          </button>
          <nav
            id="admin-sections-nav"
            className={`admin-sidebar__nav${menuOpen ? " admin-sidebar__nav--open" : ""}`}
            aria-label="Dashboard sections"
          >
            {SECTIONS.map(({ id, label, icon: Icon }) => (
              <button type="button" key={id} className={activeSection === id ? "is-active" : ""}
                aria-current={activeSection === id ? "page" : undefined} onClick={() => chooseSection(id)}>
                <Icon size={18} aria-hidden="true" /> <span>{label}</span>
              </button>
            ))}
          </nav>
          <button type="button" className="admin-sidebar__logout" onClick={logout}>
            <LogOut size={18} aria-hidden="true" /> Sign out
          </button>
        </aside>

        <main className="admin-dashboard__main">
          {errorMessage && <Alert title="Dashboard unavailable">{errorMessage}</Alert>}
          <Suspense fallback={<p className="admin-empty" role="status">Loading section…</p>}>
            {activeSection === "overview" && (
              <Overview summary={summary} loading={loading} onNavigate={chooseSection} onRefresh={loadDashboard} />
            )}
            {activeSection === "grievances" && (
              <AdminGrievances
                key={grievanceFilters?.key || "plain"}
                initialFilters={grievanceFilters || {}}
                departments={summary?.departmentSummary || []}
                onChanged={loadDashboard}
              />
            )}
            {activeSection === "escalations" && <AdminEscalations />}
            {activeSection === "departments" && <AdminDepartments />}
            {activeSection === "managers" && <AdminManagers />}
            {activeSection === "reports" && <AdminReports />}
            {activeSection === "announcements" && <AdminAnnouncements />}
            {activeSection === "contact-messages" && <AdminContactMessages />}
            {activeSection === "activity" && <AdminActivityLogs />}
          </Suspense>
          <div className="admin-dashboard__footer-note">National Grievance Redressal Portal · Administrative workspace</div>
        </main>
      </div>
    </PortalLayout>
  );
}
