import { BASE_URL, request } from "./apiClient";
import { tokenStorage } from "./tokenStorage";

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
  // Officer Management & Work Distribution (every call is limited to the signed-in manager's own department by the server).
  officers: (params) => request(`/manager/officers${queryString(params)}`, { auth: true }),
  assignableOfficers: () => request("/manager/officers/active", { auth: true }),
  officerWorkload: () => request("/manager/officers/workload", { auth: true }),
  officer: (id) => request(`/manager/officers/${encodeURIComponent(id)}`, { auth: true }),
  eligibleGrievances: (params) => request(`/manager/assignments/eligible${queryString(params)}`, { auth: true }),
  assignedGrievances: (params) => request(`/manager/assignments/assigned${queryString(params)}`, { auth: true }),
  assignmentHistory: (params) => request(`/manager/assignments/history${queryString(params)}`, { auth: true }),
  assignGrievance: (payload) => request("/manager/assignments", { method: "POST", auth: true, body: payload }),
  reassignGrievance: (payload) => request("/manager/assignments/reassign", { method: "POST", auth: true, body: payload }),
  // Escalation Management (records only; limited to the signed-in manager's own department by the server).
  escalationSummary: () => request("/manager/escalations/summary", { auth: true }),
  escalations: (params) => request(`/manager/escalations${queryString(params)}`, { auth: true }),
  escalationHistory: (params) => request(`/manager/escalations/history${queryString(params)}`, { auth: true }),
  escalatableGrievances: (params) => request(`/manager/escalations/eligible${queryString(params)}`, { auth: true }),
  createEscalation: (payload) => request("/manager/escalations", { method: "POST", auth: true, body: payload }),
  // Reports > Officer-wise performance (real officer assignment records of the manager's own department).
  officerPerformance: (params) => request(`/manager/officers/performance${queryString(params)}`, { auth: true }),
  exportOfficerPerformance: async (params) => {
    const token = tokenStorage.get();
    const response = await fetch(`${BASE_URL}/manager/officers/performance/export${queryString(params)}`, {
      method: "GET",
      headers: token ? { Authorization: `Bearer ${token}` } : {},
    });
    if (!response.ok) {
      const data = await response.json().catch(() => null);
      throw new Error(data?.message || "Could not export officer performance.");
    }
    return response.blob();
  },
  exportGrievances: async (params) => {
    const token = tokenStorage.get();
    const response = await fetch(`${BASE_URL}/grievances/export${queryString(params)}`, {
      method: "GET",
      headers: token ? { Authorization: `Bearer ${token}` } : {},
    });
    if (!response.ok) {
      const data = await response.json().catch(() => null);
      throw new Error(data?.message || "Could not export department report.");
    }
    return response.blob();
  },
};
