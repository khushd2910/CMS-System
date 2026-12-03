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
