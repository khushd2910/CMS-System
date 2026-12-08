import { request } from "./apiClient";

export const officerService = {
  dashboard: () => request("/officer/dashboard", { auth: true }),
  grievance: (id) => request(`/officer/grievances/${encodeURIComponent(id)}`, { auth: true }),
  updateStatus: (id, payload) =>
    request(`/officer/grievances/${encodeURIComponent(id)}/status`, {
      method: "PATCH",
      auth: true,
      body: payload,
    }),
};
