import { BASE_URL, ApiError, request } from "./apiClient";
import { tokenStorage } from "./tokenStorage";

const queryString = (params = {}) => {
  const search = new URLSearchParams();
  Object.entries(params).forEach(([key, value]) => {
    if (value !== undefined && value !== null && value !== "") search.set(key, String(value));
  });
  const encoded = search.toString();
  return encoded ? `?${encoded}` : "";
};

export const adminService = {
  dashboard: () => request("/admin/dashboard", { auth: true }),
  departments: (params) => request(`/admin/departments${queryString(params)}`, { auth: true }),
  department: (id) => request(`/admin/departments/${encodeURIComponent(id)}`, { auth: true }),
  createDepartment: (payload) => request("/departments", { method: "POST", auth: true, body: payload }),
  updateDepartment: (id, payload) =>
    request(`/departments/${encodeURIComponent(id)}`, { method: "PATCH", auth: true, body: payload }),
  managers: (params) => request(`/admin/managers${queryString(params)}`, { auth: true }),
  createManager: (payload) => request("/admin/managers", { method: "POST", auth: true, body: payload }),
  updateManager: (id, payload) =>
    request(`/admin/managers/${encodeURIComponent(id)}`, { method: "PATCH", auth: true, body: payload }),
  // Officer Management (staff directory; officers are records, not login accounts).
  officers: (params) => request(`/admin/officers${queryString(params)}`, { auth: true }),
  officer: (id) => request(`/admin/officers/${encodeURIComponent(id)}`, { auth: true }),
  createOfficer: (payload) => request("/admin/officers", { method: "POST", auth: true, body: payload }),
  updateOfficer: (id, payload) =>
    request(`/admin/officers/${encodeURIComponent(id)}`, { method: "PATCH", auth: true, body: payload }),
  updateOfficerStatus: (id, status) =>
    request(`/admin/officers/${encodeURIComponent(id)}/status`, { method: "PATCH", auth: true, body: { status } }),
  grievances: (params) => request(`/grievances${queryString(params)}`, { auth: true }),
  // One grievance with its full history and the status changes this admin may make right now.
  grievance: (id) => request(`/grievances/${encodeURIComponent(id)}`, { auth: true }),
  updateGrievanceStatus: (id, payload) =>
    request(`/grievances/${encodeURIComponent(id)}/status`, { method: "PATCH", auth: true, body: payload }),
  updateGrievancePriority: (id, payload) =>
    request(`/grievances/${encodeURIComponent(id)}/priority`, { method: "PATCH", auth: true, body: payload }),
  assignGrievance: (id, payload) =>
    request(`/grievances/${encodeURIComponent(id)}/assign-department`, {
      method: "PATCH",
      auth: true,
      body: payload,
    }),
  // Notifications & Announcements. Departments for the audience drop-down come from the existing public list.
  activeDepartments: () => request("/departments?active=true&limit=100", { auth: true }),
  announcements: (params) => request(`/admin/announcements${queryString(params)}`, { auth: true }),
  announcement: (id) => request(`/admin/announcements/${encodeURIComponent(id)}`, { auth: true }),
  createAnnouncement: (payload) => request("/admin/announcements", { method: "POST", auth: true, body: payload }),
  updateAnnouncement: (id, payload) =>
    request(`/admin/announcements/${encodeURIComponent(id)}`, { method: "PATCH", auth: true, body: payload }),
  deleteAnnouncement: (id) =>
    request(`/admin/announcements/${encodeURIComponent(id)}`, { method: "DELETE", auth: true }),
  announcementHistory: (params) => request(`/admin/announcements/history${queryString(params)}`, { auth: true }),
  contactMessages: (params) => request(`/admin/contact-messages${queryString(params)}`, { auth: true }),
  contactMessage: (id) => request(`/admin/contact-messages/${encodeURIComponent(id)}`, { auth: true }),
  updateContactMessage: (id, payload) =>
    request(`/admin/contact-messages/${encodeURIComponent(id)}`, { method: "PATCH", auth: true, body: payload }),
  // Reports & Analytics (admin only). Dates are YYYY-MM-DD; the server validates them again.
  report: (params) => request(`/admin/reports${queryString(params)}`, { auth: true }),
  // CSV / PDF downloads are not JSON, so they use fetch directly (still with the login token). Resolves a Blob.
  downloadReport: async (kind, params) => {
    const path = kind === "pdf" ? "/admin/reports/export-pdf" : "/admin/reports/export";
    let response;
    try {
      response = await fetch(`${BASE_URL}${path}${queryString(params)}`, {
        headers: { Authorization: `Bearer ${tokenStorage.get() || ""}` },
      });
    } catch {
      throw new ApiError({ status: 0, code: "NETWORK", message: "Could not reach the server." });
    }
    if (!response.ok) {
      let message = `Export failed with status ${response.status}.`;
      try {
        message = (await response.json()).message || message;
      } catch {
        // not JSON: keep the generic message
      }
      throw new ApiError({ status: response.status, message });
    }
    return {
      blob: await response.blob(),
      rowCount: Number(response.headers.get("X-Export-Row-Count")) || 0,
      truncated: response.headers.get("X-Export-Truncated") === "true",
    };
  },
  // Activity Logs (read-only). The filters are validated by the server.
  auditLogs: (params) => request(`/admin/audit-logs${queryString(params)}`, { auth: true }),
  auditLogSummary: () => request("/admin/audit-logs/summary", { auth: true }),
  auditLog: (id) => request(`/admin/audit-logs/${encodeURIComponent(id)}`, { auth: true }),
  // CSV download of the filtered logs. Not JSON, so it uses fetch directly (still with the login token).
  // Resolves { blob, rowCount, truncated }.
  exportAuditLogs: async (params) => {
    let response;
    try {
      response = await fetch(`${BASE_URL}/admin/audit-logs/export${queryString(params)}`, {
        headers: { Authorization: `Bearer ${tokenStorage.get() || ""}`, Accept: "text/csv" },
      });
    } catch {
      throw new ApiError({ status: 0, code: "NETWORK", message: "Could not reach the server." });
    }
    if (!response.ok) {
      let message = `Export failed with status ${response.status}.`;
      try {
        message = (await response.json()).message || message;
      } catch {
        // not JSON: keep the generic message
      }
      throw new ApiError({ status: response.status, message });
    }
    return {
      blob: await response.blob(),
      rowCount: Number(response.headers.get("X-Export-Row-Count")) || 0,
      truncated: response.headers.get("X-Export-Truncated") === "true",
    };
  },
};
