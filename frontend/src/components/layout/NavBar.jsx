import { useCallback, useEffect, useRef, useState } from "react";
import { Link, useLocation } from "react-router-dom";
import { Bell, LogOut, Menu, X } from "lucide-react";
import { useAuth } from "../../context/AuthContext";
import { citizenService, NOTIFICATIONS_UPDATED_EVENT } from "../../services/citizenService";
import { homePathForRole } from "../../config/auth.config";

const PUBLIC_LINKS = [
  { to: "/", label: "Home" },
  { to: "/about", label: "About Us" },
  { to: "/services", label: "Services" },
  { to: "/announcements", label: "Announcements" },
  { to: "/contact", label: "Contact Us" },
];

const CITIZEN_LINKS = [
  { to: "/citizen/dashboard", label: "Dashboard" },
  { to: "/citizen/grievances/new/personal-details", label: "Submit New Grievance", activePrefix: "/citizen/grievances/new" },
  { to: "/citizen/grievances", label: "My Grievances", isHistory: true },
  { to: "/citizen/notifications", label: "Notifications", icon: Bell },
  { to: "/citizen/track", label: "Track Grievance" },
  { to: "/citizen/profile", label: "Profile" },
];

function isLinkActive(pathname, link) {
  if (link.isHistory) {
    return pathname === link.to ||
      (pathname.startsWith(`${link.to}/`) && !pathname.startsWith("/citizen/grievances/new"));
  }
  if (link.activePrefix) return pathname.startsWith(link.activePrefix);
  return pathname === link.to;
}

function NavigationLinks({ links, pathname, onNavigate, unreadCount, isCitizen }) {
  return links.map((link) => {
    const active = isLinkActive(pathname, link);
    const Icon = link.icon;
    return (
      <li key={link.to}>
        <Link
          to={link.to}
          className={`nav-bar__link${active ? " active" : ""}`}
          aria-current={active ? "page" : undefined}
          onClick={onNavigate}
        >
          {Icon && <Icon size={16} aria-hidden="true" />}
          <span>{link.label}</span>
          {isCitizen && link.to === "/citizen/notifications" && unreadCount > 0 && (
            <span className="nav-bar__count" aria-label={`${unreadCount} unread`}>
              {unreadCount > 99 ? "99+" : unreadCount}
            </span>
          )}
        </Link>
      </li>
    );
  });
}

export default function NavBar() {
  const { pathname } = useLocation();
  const { status, user, logout } = useAuth();
  const isCitizen = status === "authenticated" && user?.role === "citizen";
  const isAuthenticated = status === "authenticated";
  const isAnonymous = status !== "authenticated";
  const isStaff = isAuthenticated && ["admin", "manager"].includes(user?.role);
  const roleLabel = user?.role === "admin" ? "Administrator" : user?.role === "manager" ? "Manager" : "Account";
  const dashboardLinks = isCitizen || isAnonymous
    ? CITIZEN_LINKS.slice(0, 1)
    : isStaff
      ? [{ to: homePathForRole(user.role), label: "Dashboard" }]
      : [];
  const [open, setOpen] = useState(false);
  const [drawerMounted, setDrawerMounted] = useState(false);
  const [unreadCount, setUnreadCount] = useState(0);
  const [countError, setCountError] = useState("");
  const toggleRef = useRef(null);
  const drawerRef = useRef(null);
  const closeTimer = useRef(null);
  const links = [...PUBLIC_LINKS, ...dashboardLinks, ...(isCitizen ? CITIZEN_LINKS.slice(1) : [])];

  const closeMenu = useCallback(() => {
    setOpen(false);
    clearTimeout(closeTimer.current);
    closeTimer.current = setTimeout(() => setDrawerMounted(false), 180);
  }, []);

  function openMenu() {
    clearTimeout(closeTimer.current);
    setDrawerMounted(true);
    setOpen(true);
  }

  const refreshUnreadCount = useCallback(async () => {
    if (!isCitizen) {
      setUnreadCount(0);
      setCountError("");
      return;
    }
    try {
      const result = await citizenService.notifications({ page: 1, limit: 1 });
      setUnreadCount(result.unreadCount || 0);
      setCountError("");
    } catch (error) {
      setCountError(error.message || "Unread notification count is unavailable.");
    }
  }, [isCitizen]);

  useEffect(() => { refreshUnreadCount(); }, [refreshUnreadCount, pathname]);

  useEffect(() => {
    const refresh = () => refreshUnreadCount();
    window.addEventListener(NOTIFICATIONS_UPDATED_EVENT, refresh);
    return () => window.removeEventListener(NOTIFICATIONS_UPDATED_EVENT, refresh);
  }, [refreshUnreadCount]);

  useEffect(() => {
    if (!open) return undefined;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const focusables = () => drawerRef.current?.querySelectorAll(
      'a[href], button:not([disabled]), [tabindex]:not([tabindex="-1"])'
    ) || [];
    focusables()[0]?.focus();

    function handleKeyDown(event) {
      if (event.key === "Escape") {
        event.preventDefault();
        closeMenu();
      }
      if (event.key !== "Tab") return;
      const items = [...focusables()];
      if (!items.length) return;
      if (event.shiftKey && document.activeElement === items[0]) {
        event.preventDefault();
        items[items.length - 1].focus();
      } else if (!event.shiftKey && document.activeElement === items[items.length - 1]) {
        event.preventDefault();
        items[0].focus();
      }
    }

    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.body.style.overflow = previousOverflow;
      document.removeEventListener("keydown", handleKeyDown);
      if (toggleRef.current) toggleRef.current.focus();
    };
  }, [open, closeMenu]);

  useEffect(() => {
    setOpen(false);
    setDrawerMounted(false);
    clearTimeout(closeTimer.current);
  }, [pathname]);

  useEffect(() => () => clearTimeout(closeTimer.current), []);

  async function handleLogout() {
    await logout();
    closeMenu();
  }

  return (
    <div className="nav-bar">
      <nav className="nav-bar__desktop" aria-label="Main navigation">
        <ul className="container nav-bar__list">
          <NavigationLinks links={links} pathname={pathname} unreadCount={unreadCount} isCitizen={isCitizen} />
          {isAnonymous && (
            <>
              <li><Link className="nav-bar__link nav-bar__link--account" to="/login">Login</Link></li>
              <li><Link className="nav-bar__link nav-bar__link--account" to="/register">Register</Link></li>
            </>
          )}
          {isAuthenticated && (
            <li>
              <button type="button" className="nav-bar__logout nav-bar__logout--desktop" onClick={handleLogout}>
                <LogOut size={16} aria-hidden="true" /> Sign out
              </button>
            </li>
          )}
        </ul>
      </nav>

      <div className="nav-bar__mobile-bar">
        <span>{isCitizen ? "Citizen navigation" : isAuthenticated ? `${roleLabel} navigation` : "Portal navigation"}</span>
        <button
          ref={toggleRef}
          type="button"
          className="nav-bar__toggle"
          aria-expanded={open}
          aria-controls="portal-mobile-navigation"
          onClick={() => open ? closeMenu() : openMenu()}
        >
          {open ? <X size={21} aria-hidden="true" /> : <Menu size={21} aria-hidden="true" />}
          <span>{open ? "Close menu" : "Menu"}</span>
        </button>
      </div>

      <div
        className={`nav-bar__drawer${open ? " nav-bar__drawer--open" : " nav-bar__drawer--closing"}`}
        hidden={!drawerMounted}
        aria-hidden={!open}
        inert={!open}
      >
        <button type="button" className="nav-bar__backdrop" aria-label="Close navigation" onClick={closeMenu} tabIndex={-1} />
        <div
          id="portal-mobile-navigation"
          ref={drawerRef}
          className="nav-bar__drawer-panel"
          role="dialog"
          aria-modal="true"
          aria-label="Portal navigation"
        >
          <div className="nav-bar__drawer-heading">
            <div>
              <strong>{isCitizen ? "Citizen Portal" : isAuthenticated ? `${roleLabel} Portal` : "Navigation"}</strong>
              {isCitizen && <span>{user?.name || "Citizen"}</span>}
              {countError && isCitizen && <small role="status">{countError}</small>}
            </div>
            <button type="button" className="nav-bar__close" aria-label="Close navigation" onClick={closeMenu}>
              <X size={21} aria-hidden="true" />
            </button>
          </div>
          <nav aria-label="Mobile navigation">
            <ul className="nav-bar__drawer-links">
              <NavigationLinks links={links} pathname={pathname} onNavigate={closeMenu} unreadCount={unreadCount} isCitizen={isCitizen} />
              {isAnonymous && (
                <>
                  <li><Link className="nav-bar__link nav-bar__link--account" to="/login" onClick={closeMenu}>Login</Link></li>
                  <li><Link className="nav-bar__link nav-bar__link--account" to="/register" onClick={closeMenu}>Register</Link></li>
                </>
              )}
            </ul>
          </nav>
          {isAuthenticated && (
            <div className="nav-bar__drawer-footer">
              <button type="button" className="nav-bar__logout" onClick={handleLogout}>
                <LogOut size={17} aria-hidden="true" /> Sign out
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
