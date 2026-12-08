import { request } from "./apiClient";

// One function per backend endpoint (see backend/routes/auth.routes.js).
export const authService = {
  // Citizen sign-in. identifier is an email address.
  // -> { user: {id, role, name, email, departmentId}, token, tokenType, expiresIn }
  login: ({ identifier, password, captchaId, captchaAnswer }) =>
    request("/auth/login", { method: "POST", body: { identifier, password, captchaId, captchaAnswer } }),

  // -> signed-in citizen session. Code is single-use, expires after ten minutes, and allows five attempts.
  verifyEmail: (payload) =>
    request("/auth/verify-email", { method: "POST", body: payload }),

  // -> { message }. The answer is the same whether or not the account exists.
  resendVerification: ({ identifier }) =>
    request("/auth/resend-verification", { method: "POST", body: { identifier } }),

  // -> { requiresVerification: true }; the user is created only after email verification.
  // Status 409: serverCode EMAIL_EXISTS.
  register: (payload) => request("/auth/register", { method: "POST", body: payload }),

  // -> { id, image (SVG data URI), expiresInSeconds }. Each CAPTCHA works once.
  captcha: (options) => request("/auth/captcha", options),

  // -> same shape as login. Admin accounts only; needs a valid CAPTCHA answer.
  adminLogin: ({ email, password, captchaId, captchaAnswer }) =>
    request("/auth/admin-login", { method: "POST", body: { email, password, captchaId, captchaAnswer } }),

  verifyAdminLoginOtp: ({ challengeId, code }) =>
    request("/auth/admin-login/verify-otp", { method: "POST", body: { challengeId, code } }),

  resendAdminLoginOtp: ({ challengeId }) =>
    request("/auth/admin-login/resend-otp", { method: "POST", body: { challengeId } }),

  // -> same shape as login. Department managers only; needs a valid CAPTCHA answer.
  managerLogin: ({ email, password, captchaId, captchaAnswer }) =>
    request("/auth/manager-login", { method: "POST", body: { email, password, captchaId, captchaAnswer } }),

  // -> { message }. The answer is the same whether or not the account exists.
  forgotPassword: ({ email, captchaId, captchaAnswer }) =>
    request("/auth/forgot-password", { method: "POST", body: { email, captchaId, captchaAnswer } }),
  forgotStaffPassword: ({ email, captchaId, captchaAnswer }) =>
    request("/auth/staff/forgot-password", { method: "POST", body: { email, captchaId, captchaAnswer } }),

  // -> { message }. Status 400 with "token" in the message: the link is invalid or expired.
  resetPassword: ({ token, password, staffMode = false }) =>
    request(`/auth/${staffMode ? "staff/" : ""}reset-password/${encodeURIComponent(token)}`, { method: "POST", body: { password } }),

  // -> { user }   (needs the Bearer token)
  me: (options) => request("/auth/me", { auth: true, ...options }),
  updateProfile: (payload) => request("/auth/me", { method: "PATCH", auth: true, body: payload }),

  // Email change, step 1: sends a verification link to the NEW address (needs the current password).
  // -> { message, pendingEmail, expiresInSeconds }. Status 400 serverCode INVALID_PASSWORD, 409 EMAIL_EXISTS, 429 rate limit.
  requestEmailChange: ({ email, currentPassword }) =>
    request("/auth/me/email-change", { method: "POST", auth: true, body: { email, currentPassword } }),

  // Signed-in citizen changes their own password. -> { message, user, token } (a fresh token: other devices are signed out).
  // Status 400 serverCode INVALID_PASSWORD = wrong current password, 429 = too many attempts.
  changePassword: ({ currentPassword, newPassword }) =>
    request("/auth/me/change-password", { method: "POST", auth: true, body: { currentPassword, newPassword } }),

  // Email change, step 2: the page opened by the emailed link calls this. -> { message, email }
  verifyEmailChange: (token) =>
    request(`/auth/verify-email-change/${encodeURIComponent(token)}`, { method: "POST", notifyOnExpiry: false }),

  // Deletes (anonymises) the citizen account. Needs the password and confirm: "DELETE".
  // 409 while open grievances exist.
  deleteAccount: ({ password, confirm }) =>
    request("/auth/me", { method: "DELETE", auth: true, body: { password, confirm } }),

  // Active citizen: swaps the current token for a fresh 30-minute one (limited to 8 hours after sign-in in total).
  // -> same shape as login. Status 401 = the session is over (expired, revoked, or at its maximum length).
  refresh: () => request("/auth/refresh", { method: "POST", auth: true }),

  // -> { message }
  logout: () => request("/auth/logout", { method: "POST", auth: true, notifyOnExpiry: false }),
};
