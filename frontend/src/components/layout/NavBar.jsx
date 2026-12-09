import { useCallback, useEffect, useRef, useState } from "react";
import { Link, useLocation } from "react-router-dom";
import { Bell, LogOut, Menu, User, X } from "lucide-react";
import { useAuth } from "../../context/AuthContext";
import { citizenService, NOTIFICATIONS_UPDATED_EVENT } from "../../services/citizenService";
import { homePathForRole } from "../../config/auth.config";
import NavDropdown from "./NavDropdown";

// ---------------------------------------------------------------------------
// Link lists.
//
// Every role has two lists:
//   main - shown directly in the desktop navbar
//   more - shown inside the "More" dropdown
//
// A "main" link marked `low: true` is the lowest priority. On laptops that are
// a bit narrow (1024-1180px) it moves into the "More" menu with CSS only, so
// the navbar never has to wrap onto a second line.
// ---------------------------------------------------------------------------
const HOME = { to: "/", label: "Home" };
const ABOUT = { to: "/about", label: "About Us" };
const SERVICES = { to: "/services", label: "Services" };
const ANNOUNCEMENTS = { to: "/announcements", label: "Announcements" };
const CONTACT = { to: "/contact", label: "Contact Us" };

const VISITOR_MAIN = [HOME, { to: "/track", label: "Track Grievance" }, ABOUT, SERVICES, ANNOUNCEMENTS, CONTACT];

const CITIZEN_MAIN = [
  HOME,
  { to: "/citizen/dashboard", label: "Dashboard" },
  {
    to: "/citizen/grievances/new/personal-details",
    label: "Submit New Grievance",
    activePrefix: "/citizen/grievances/new",
    cta: true, // the one highlighted call-to-action button
  },
  { to: "/citizen/grievances", label: "My Grievances", isHistory: true },
  { to: "/citizen/track", label: "Track Grievance", low: true },
];
const CITIZEN_MORE = [ANNOUNCEMENTS, ABOUT, SERVICES, CONTACT];

const CITIZEN_NOTIFICATIONS = { to: "/citizen/notifications", label: "Notifications", icon: Bell };
const CITIZEN_PROFILE = { to: "/citizen/profile", label: "Profile", icon: User };

const MANAGER_MAIN = [
  HOME,
  { to: homePathForRole("manager"), label: "Dashboard" },
  { to: "/manager/grievances", label: "Grievances", activePrefix: "/manager/grievances" },
  { to: "/manager/escalations", label: "Escalations" },
];
const MANAGER_MORE = [
  { to: "/manager/progress", label: "Progress Monitoring" },
  { to: "/manager/reports", label: "Reports" },
  ANNOUNCEMENTS,
  ABOUT,
  SERVICES,
  CONTACT,
];

const ADMIN_MAIN = [HOME, { to: homePathForRole("admin"), label: "Dashboard" }, ANNOUNCEMENTS];
const ADMIN_MORE = [ABOUT, SERVICES, CONTACT];

function isLinkActive(pathname, link) {
  if (link.isHistory) {
    return pathname === link.to ||
      (pathname.startsWith(`${link.to}/`) && !pathname.startsWith("/citizen/grievances/new"));
  }
  if (link.activePrefix) return pathname.startsWith(link.activePrefix);
  return pathname === link.to;
}

function formatCount(count) {
  return count > 99 ? "99+" : String(count);
}

// A plain list of links. Used by the desktop bar and by the mobile drawer.
function NavigationLinks({ links, pathname, onNavigate, unreadCount, showCount, className = "" }) {
  return links.map((link) => {
    const active = isLinkActive(pathname, link);
    const Icon = link.icon;
    const classes = [
      "nav-bar__link",
      link.cta ? "nav-bar__link--cta" : "",
      active ? "active" : "",
    ].filter(Boolean).join(" ");
    return (
      <li key={link.to} className={`${link.low ? "nav-bar__item--low" : ""} ${className}`.trim() || undefined}>
        <Link
          to={link.to}
          className={classes}
          aria-current={active ? "page" : undefined}
          onClick={onNavigate}
        >
          {Icon && <Icon size={16} aria-hidden="true" />}
          <span>{link.label}</span>
          {showCount && link.to === "/citizen/notifications" && unreadCount > 0 && (
            <span className="nav-bar__count" aria-label={`${unreadCount} unread`}>
              {formatCount(unreadCount)}
            </span>
          )}
        </Link>
      </li>
    );
  });
}

// The unread-notification badge is remembered between pages. Every page renders its own NavBar, so without this
// each navigation would ask the server again. It is refreshed at most once a minute, plus whenever the citizen
// reads or deletes a notification (NOTIFICATIONS_UPDATED_EVENT) or comes back to the tab.
const UNREAD_MAX_AGE_MS = 60 * 1000;
const unreadCache = { userId: null, count: 0, fetchedAt: 0 };

export default function NavBar() {
  const { pathname } = useLocation();
  const { status, user, logout } = useAuth();
  const isAuthenticated = status === "authenticated";
  const isAnonymous = !isAuthenticated;
  const isCitizen = isAuthenticated && user?.role === "citizen";
  const isManager = isAuthenticated && user?.role === "manager";
  const isAdmin = isAuthenticated && user?.role === "admin";
  const roleLabel = isAdmin ? "Administrator" : isManager ? "Manager" : isCitizen ? "Citizen" : "Account";
  const displayName = (user?.name || "").trim() || roleLabel;
  const initial = displayName.charAt(0).toUpperCase();

  // Pick the links for the current role.
  let mainLinks = VISITOR_MAIN;
  let moreLinks = [];
  if (isCitizen) { mainLinks = CITIZEN_MAIN; moreLinks = CITIZEN_MORE; }
  else if (isManager) { mainLinks = MANAGER_MAIN; moreLinks = MANAGER_MORE; }
  else if (isAdmin) { mainLinks = ADMIN_MAIN; moreLinks = ADMIN_MORE; }
  const accountLinks = isCitizen ? [CITIZEN_NOTIFICATIONS, CITIZEN_PROFILE] : [];

  const [open, setOpen] = useState(false);
  const [drawerMounted, setDrawerMounted] = useState(false);
  const userId = user?.id || user?._id || null;
  const [unreadCount, setUnreadCount] = useState(() => (unreadCache.userId && unreadCache.userId === userId ? unreadCache.count : 0));
  const [countError, setCountError] = useState("");
  const [stuck, setStuck] = useState(false);
  const rootRef = useRef(null);
  const toggleRef = useRef(null);
  const drawerRef = useRef(null);
  const closeTimer = useRef(null);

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

  const refreshUnreadCount = useCallback(async (force = false) => {
    if (!isCitizen) {
      setUnreadCount(0);
      setCountError("");
      return;
    }
    const cacheIsFresh = unreadCache.userId === userId && Date.now() - unreadCache.fetchedAt < UNREAD_MAX_AGE_MS;
    if (!force && cacheIsFresh) {
      setUnreadCount(unreadCache.count);
      return;
    }
    // Mark the cache as just fetched before asking, so two NavBars mounting together make one request.
    unreadCache.userId = userId;
    unreadCache.fetchedAt = Date.now();
    try {
      const result = await citizenService.notifications({ page: 1, limit: 1 });
      unreadCache.count = result.unreadCount || 0;
      setUnreadCount(unreadCache.count);
      setCountError("");
    } catch (error) {
      unreadCache.fetchedAt = 0; // try again next time
      setCountError(error.message || "Unread notification count is unavailable.");
    }
  }, [isCitizen, userId]);

  useEffect(() => { refreshUnreadCount(); }, [refreshUnreadCount, pathname]);

  useEffect(() => {
    const refresh = () => refreshUnreadCount(true);
    const onVisible = () => { if (document.visibilityState === "visible") refreshUnreadCount(); };
    window.addEventListener(NOTIFICATIONS_UPDATED_EVENT, refresh);
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      window.removeEventListener(NOTIFICATIONS_UPDATED_EVENT, refresh);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [refreshUnreadCount]);

  // Add a small shadow once the navbar is "stuck" to the top of the window.
  useEffect(() => {
    // Scroll events can fire many times per frame. Measure at most once per frame (requestAnimationFrame);
    // React skips the re-render when the value has not changed, so scrolling does not re-render the navbar.
    let frame = 0;
    function measure() {
      frame = 0;
      const top = rootRef.current?.getBoundingClientRect().top ?? 1;
      setStuck(top <= 0 && window.scrollY > 0);
    }
    function update() {
      if (!frame) frame = window.requestAnimationFrame(measure);
    }
    measure();
    window.addEventListener("scroll", update, { passive: true });
    window.addEventListener("resize", update);
    return () => {
      if (frame) window.cancelAnimationFrame(frame);
      window.removeEventListener("scroll", update);
      window.removeEventListener("resize", update);
    };
  }, []);

  // Drawer behaviour: scroll lock, focus trap, Esc to close.
  useEffect(() => {
    if (!open) return undefined;
    const toggle = toggleRef.current;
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
      if (toggle) toggle.focus();
    };
  }, [open, closeMenu]);

  // If the window is widened to laptop size while the drawer is open, close it
  // (otherwise the page would stay scroll-locked behind a hidden drawer).
  useEffect(() => {
    const query = window.matchMedia("(min-width: 1024px)");
    function handleChange(event) {
      if (event.matches) {
        setOpen(false);
        setDrawerMounted(false);
        clearTimeout(closeTimer.current);
      }
    }
    query.addEventListener("change", handleChange);
    return () => query.removeEventListener("change", handleChange);
  }, []);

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

  // Items for the "More" dropdown: its own links, plus the low-priority main
  // links. Those extra ones are hidden by CSS unless the screen is narrow.
  const moreItems = [
    ...mainLinks.filter((link) => link.low).map((link) => ({
      key: `low-${link.to}`,
      to: link.to,
      label: link.label,
      active: isLinkActive(pathname, link),
      className: "nav-dropdown__item--narrow-only",
    })),
    ...moreLinks.map((link) => ({
      key: link.to,
      to: link.to,
      label: link.label,
      active: isLinkActive(pathname, link),
    })),
  ];
  const moreHasActive = moreItems.some((item) => item.active);

  const notificationsActive = pathname === CITIZEN_NOTIFICATIONS.to;
  const bellLabel = unreadCount > 0
    ? `Notifications, ${unreadCount > 99 ? "more than 99" : unreadCount} unread`
    : "Notifications";

  const drawerMainLinks = [...mainLinks, ...moreLinks];

  return (
    <div ref={rootRef} className={`nav-bar${stuck ? " nav-bar--stuck" : ""}`}>
      <nav className="nav-bar__desktop" aria-label="Main navigation">
        <div className="container nav-bar__row">
          <ul className="nav-bar__list">
            <NavigationLinks links={mainLinks} pathname={pathname} />
            {moreItems.length > 0 && (
              <li className="nav-bar__more">
                <NavDropdown
                  buttonLabel="More"
                  menuLabel="More pages"
                  items={moreItems}
                  highlighted={moreHasActive}
                />
              </li>
            )}
          </ul>

          <div className="nav-bar__account">
            {isAnonymous && (
              <>
                <Link
                  className={`nav-bar__link${pathname === "/login" ? " active" : ""}`}
                  to="/login"
                  aria-current={pathname === "/login" ? "page" : undefined}
                >
                  Login
                </Link>
                <Link
                  className={`nav-bar__link nav-bar__link--cta${pathname === "/register" ? " active" : ""}`}
                  to="/register"
                  aria-current={pathname === "/register" ? "page" : undefined}
                >
                  Register
                </Link>
              </>
            )}

            {isCitizen && (
              <Link
                to={CITIZEN_NOTIFICATIONS.to}
                className={`nav-bell${notificationsActive ? " active" : ""}`}
                aria-label={bellLabel}
                aria-current={notificationsActive ? "page" : undefined}
              >
                <Bell size={20} aria-hidden="true" />
                {/* The badge floats over the bell, so it never changes the navbar's width. */}
                {unreadCount > 0 && (
                  <span className="nav-bell__badge" aria-hidden="true">{formatCount(unreadCount)}</span>
                )}
              </Link>
            )}

            {isAuthenticated && (
              <NavDropdown
                className="nav-user"
                buttonClassName="nav-user__button"
                align="right"
                ariaLabel={`${displayName}, account menu`}
                menuLabel="Account"
                showChevron
                buttonLabel={(
                  <>
                    <span className="nav-user__avatar" aria-hidden="true">{initial}</span>
                    <span className="nav-user__name">{displayName}</span>
                  </>
                )}
                header={(
                  <div className="nav-dropdown__header">
                    <strong>{displayName}</strong>
                    <span>{roleLabel}</span>
                  </div>
                )}
                items={[
                  ...(isCitizen ? [{
                    key: "profile",
                    to: CITIZEN_PROFILE.to,
                    label: "Profile",
                    icon: User,
                    active: pathname === CITIZEN_PROFILE.to,
                  }] : []),
                  { key: "signout", label: "Sign out", icon: LogOut, onSelect: handleLogout, className: "nav-dropdown__item--danger" },
                ]}
              />
            )}
          </div>
        </div>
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
              {isAuthenticated && <span>{user?.name || roleLabel}</span>}
              {countError && isCitizen && <small role="status">{countError}</small>}
            </div>
            <button type="button" className="nav-bar__close" aria-label="Close navigation" onClick={closeMenu}>
              <X size={21} aria-hidden="true" />
            </button>
          </div>
          <nav aria-label="Mobile navigation">
            {/* Group 1: main links */}
            <ul className="nav-bar__drawer-links">
              <NavigationLinks links={drawerMainLinks} pathname={pathname} onNavigate={closeMenu} />
            </ul>
            {/* Group 2: account links */}
            {(accountLinks.length > 0 || isAnonymous) && (
              <>
                <p className="nav-bar__drawer-group" id="drawer-account-heading">Account</p>
                <ul className="nav-bar__drawer-links" aria-labelledby="drawer-account-heading">
                  {isAnonymous ? (
                    <>
                      <li>
                        <Link
                          className={`nav-bar__link${pathname === "/login" ? " active" : ""}`}
                          to="/login"
                          aria-current={pathname === "/login" ? "page" : undefined}
                          onClick={closeMenu}
                        >
                          Login
                        </Link>
                      </li>
                      <li>
                        <Link
                          className={`nav-bar__link nav-bar__link--cta${pathname === "/register" ? " active" : ""}`}
                          to="/register"
                          aria-current={pathname === "/register" ? "page" : undefined}
                          onClick={closeMenu}
                        >
                          Register
                        </Link>
                      </li>
                    </>
                  ) : (
                    <NavigationLinks
                      links={accountLinks}
                      pathname={pathname}
                      onNavigate={closeMenu}
                      unreadCount={unreadCount}
                      showCount={isCitizen}
                    />
                  )}
                </ul>
              </>
            )}
          </nav>
          {/* Group 3: sign out */}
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
