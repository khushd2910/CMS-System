import { BASE_URL, ApiError, notifySessionEnded, request } from "./apiClient";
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
  dashboard: (signal) => request("/admin/dashboard", { auth: true, signal }),
  users: (params) => request(`/admin/users${queryString(params)}`, { auth: true }),
  createUser: (payload) => request("/admin/users", { method: "POST", auth: true, body: payload }),
  updateUser: (id, payload) => request(`/admin/users/${encodeURIComponent(id)}`, { method: "PATCH", auth: true, body: payload }),
  bulkUpdateUserStatus: (ids, isActive) => request("/admin/users/bulk-status", {
    method: "PATCH", auth: true, body: { ids, isActive },
  }),
  departments: (params) => request(`/admin/departments${queryString(params)}`, { auth: true }),
  department: (id) => request(`/admin/departments/${encodeURIComponent(id)}`, { auth: true }),
  allDepartments: async (params = {}) => {
    const limit = 100;
    const departments = [];
    let page = 1;
    let totalPages = 1;
    do {
      const result = await request(`/admin/departments${queryString({ ...params, page, limit })}`, { auth: true });
      departments.push(...(result.departments || []));
      totalPages = result.pagination?.totalPages || 1;
      page += 1;
    } while (page <= totalPages);
    return departments;
  },
  downloadListCsv: async (kind) => {
    const csvCell = (value) => {
      let text = value === undefined || value === null ? "" : String(value);
      if (/^[=+\-@]/.test(text)) text = `'${text}`;
      if (/[",\r\n]/.test(text)) text = `"${text.replaceAll('"', '""')}"`;
      return text;
    };
    let rows = [];
    let columns = [];
    let page = 1;
    let totalPages = 1;
    if (kind === "departments") {
      const items = await adminService.allDepartments();
      columns = ["Department ID", "Name", "Status", "Contact Email", "Contact Number", "Grievances", "Managers"];
      rows = items.map((item) => [item.code, item.name, item.isActive === false ? "Inactive" : "Active", item.contactEmail, item.contactNumber, item.grievanceCount, item.managerCount]);
    } else if (kind === "managers") {
      const items = [];
      do {
        const result = await adminService.managers({ page, limit: 100 });
        items.push(...(result.managers || []));
        totalPages = result.pagination?.totalPages || 1;
        page += 1;
      } while (page <= totalPages);
      columns = ["Name", "Email", "Contact Number", "Department", "Status"];
      rows = items.map((item) => [item.name, item.email, item.contactNumber, item.departmentId?.name, item.isActive === false ? "Inactive" : "Active"]);
    } else if (kind === "officers") {
      const items = [];
      do {
        const result = await adminService.officers({ page, limit: 100 });
        items.push(...(result.officers || []));
        totalPages = result.pagination?.totalPages || 1;
        page += 1;
      } while (page <= totalPages);
      columns = ["Officer ID", "Name", "Email", "Contact Number", "Department", "Designation", "Status", "Active Assignments"];
      rows = items.map((item) => [item.officerId, item.name, item.email, item.contactNumber, item.departmentId?.name, item.designation, item.status, item.activeAssignmentCount || 0]);
    } else if (kind === "users") {
      const items = [];
      do {
        const result = await adminService.users({ page, limit: 100 });
        items.push(...(result.users || []));
        totalPages = result.pagination?.totalPages || 1;
        page += 1;
      } while (page <= totalPages);
      columns = ["Name", "Email", "Role", "Status"];
      rows = items.map((item) => [item.name, item.email, item.role, item.isActive === false ? "Inactive" : "Active"]);
    } else if (kind === "grievances") {
      const items = [];
      do {
        const result = await adminService.grievances({ page, limit: 100 });
        items.push(...(result.grievances || []));
        totalPages = result.pagination?.totalPages || 1;
        page += 1;
      } while (page <= totalPages);
      columns = ["Reference", "Title", "Status", "Priority", "Department", "Created"];
      rows = items.map((item) => [item.referenceNumber, item.title, item.status, item.priority, item.departmentId?.name, item.createdAt]);
    } else {
      throw new Error("Unknown list export type.");
    }
    const csv = `\uFEFF${[columns.map(csvCell).join(","), ...rows.map((row) => row.map(csvCell).join(","))].join("\r\n")}\r\n`;
    return { blob: new Blob([csv], { type: "text/csv;charset=utf-8" }), rowCount: rows.length };
  },
  createDepartment: (payload) => request("/departments", { method: "POST", auth: true, body: payload }),
  updateDepartment: (id, payload) =>
    request(`/departments/${encodeURIComponent(id)}`, { method: "PATCH", auth: true, body: payload }),
  managers: (params) => request(`/admin/managers${queryString(params)}`, { auth: true }),
  createManager: (payload) => request("/admin/managers", { method: "POST", auth: true, body: payload }),
  updateManager: (id, payload) =>
    request(`/admin/managers/${encodeURIComponent(id)}`, { method: "PATCH", auth: true, body: payload }),
  bulkUpdateManagerStatus: (ids, isActive) => request("/admin/managers/bulk-status", {
    method: "PATCH", auth: true, body: { ids, isActive },
  }),
  // Officer Management (staff directory; officers are records, not login accounts).
  officers: (params) => request(`/admin/officers${queryString(params)}`, { auth: true }),
  officer: (id) => request(`/admin/officers/${encodeURIComponent(id)}`, { auth: true }),
  createOfficer: (payload) => request("/admin/officers", { method: "POST", auth: true, body: payload }),
  updateOfficer: (id, payload) =>
    request(`/admin/officers/${encodeURIComponent(id)}`, { method: "PATCH", auth: true, body: payload }),
  updateOfficerStatus: (id, status) =>
    request(`/admin/officers/${encodeURIComponent(id)}/status`, { method: "PATCH", auth: true, body: { status } }),
  bulkUpdateOfficerStatus: (ids, status) => request("/admin/officers/bulk-status", {
    method: "PATCH", auth: true, body: { ids, status },
  }),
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
    const sentToken = tokenStorage.get();
    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 15000);
      try {
        response = await fetch(`${BASE_URL}${path}${queryString(params)}`, {
          headers: { Authorization: `Bearer ${sentToken || ""}` },
          signal: controller.signal,
        });
      } finally {
        clearTimeout(timer);
      }
    } catch {
      throw new ApiError({ status: 0, code: "NETWORK", message: "Could not reach the server." });
    }
    if (!response.ok) {
      if (response.status === 401) notifySessionEnded(sentToken);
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
    const sentToken = tokenStorage.get();
    let response;
    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 15000);
      try {
        response = await fetch(`${BASE_URL}/admin/audit-logs/export${queryString(params)}`, {
          headers: { Authorization: `Bearer ${sentToken || ""}`, Accept: "text/csv" },
          signal: controller.signal,
        });
      } finally {
        clearTimeout(timer);
      }
    } catch {
      throw new ApiError({ status: 0, code: "NETWORK", message: "Could not reach the server." });
    }
    if (!response.ok) {
      if (response.status === 401) notifySessionEnded(sentToken);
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
