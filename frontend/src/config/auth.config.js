// Small switches that describe what the backend currently supports.
// Change them here instead of hunting through components.

// POST /api/auth/login accepts { identifier, password, captchaId, captchaAnswer }.
// identifier is an email address.

// Roles allowed to sign in on the Citizen Login page.
// (admin and manager will get their own sign-in later.)
export const CITIZEN_PORTAL_ROLES = ["citizen"];

// Where a citizen goes after a successful login.
export const CITIZEN_HOME_PATH = "/citizen/dashboard";

// Admin sign-in page.
// The User model has no separate "Admin ID" field, so admins sign in with their email address.
// Set to true once the backend can look an admin up by an ID.
export const SUPPORTS_ADMIN_ID_LOGIN = false;
export const ADMIN_PORTAL_ROLES = ["admin"];
export const ADMIN_HOME_PATH = "/admin/dashboard";
export const ADMIN_LOGIN_PATH = "/admin/login";

// Department Manager sign-in page. Like admins, managers sign in with their email (no separate Manager ID field yet).
export const SUPPORTS_MANAGER_ID_LOGIN = false;
export const MANAGER_PORTAL_ROLES = ["manager"];
export const MANAGER_HOME_PATH = "/manager/dashboard";
export const MANAGER_LOGIN_PATH = "/manager/login";

export const SUPPORTS_OFFICER_ID_LOGIN = false;
export const OFFICER_PORTAL_ROLES = ["officer"];
export const OFFICER_HOME_PATH = "/officer/dashboard";
export const OFFICER_LOGIN_PATH = "/officer/login";

// Each role's own landing page. Used to send an already signed-in person to the right place.
export function homePathForRole(role) {
  if (role === "admin") return ADMIN_HOME_PATH;
  if (role === "manager") return MANAGER_HOME_PATH;
  if (role === "officer") return OFFICER_HOME_PATH;
  return CITIZEN_HOME_PATH;
}
