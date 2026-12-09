import { request, requestBlob } from "./apiClient";

const queryString = (params = {}) => {
  const search = new URLSearchParams();
  Object.entries(params).forEach(([key, value]) => {
    if (value !== undefined && value !== null && value !== "") search.set(key, String(value));
  });
  const encoded = search.toString();
  return encoded ? `?${encoded}` : "";
};

export const managerService = {
  dashboard: () => request("/grievances/manager-dashboard", { auth: true }),
  reports: (params) => request(`/grievances/manager-reports${queryString(params)}`, { auth: true }),
  grievances: (params) => request(`/grievances${queryString(params)}`, { auth: true }),
  grievance: (id) => request(`/grievances/${encodeURIComponent(id)}`, { auth: true }),
  updateGrievanceStatus: (id, payload) =>
    request(`/grievances/${encodeURIComponent(id)}/status`, { method: "PATCH", auth: true, body: payload }),
  updateGrievancePriority: (id, payload) =>
    request(`/grievances/${encodeURIComponent(id)}/priority`, { method: "PATCH", auth: true, body: payload }),
  // Escalation Management (records only; limited to the signed-in manager's own department by the server).
  escalationSummary: () => request("/manager/escalations/summary", { auth: true }),
  escalations: (params) => request(`/manager/escalations${queryString(params)}`, { auth: true }),
  escalationHistory: (params) => request(`/manager/escalations/history${queryString(params)}`, { auth: true }),
  escalatableGrievances: (params) => request(`/manager/escalations/eligible${queryString(params)}`, { auth: true }),
  createEscalation: (payload) => request("/manager/escalations", { method: "POST", auth: true, body: payload }),
  // Goes through the shared API client (timeout, expired-session handling, 429 messages).
  // Returns { blob, rowCount, truncated }: truncated is true when the server stopped at its row limit.
  exportGrievances: async (params) => {
    const { blob, headers } = await requestBlob(`/grievances/export${queryString(params)}`, {
      withHeaders: true,
      timeoutMs: 60000,
    });
    return {
      blob,
      rowCount: Number(headers.get("X-Export-Row-Count")) || 0,
      truncated: headers.get("X-Export-Truncated") === "true",
    };
  },
};
