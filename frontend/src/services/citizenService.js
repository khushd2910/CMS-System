import { request, requestBlob } from "./apiClient";

export const NOTIFICATIONS_UPDATED_EVENT = "cms:citizen-notifications-updated";

export function notifyNotificationsUpdated() {
  if (typeof window !== "undefined") {
    window.dispatchEvent(new Event(NOTIFICATIONS_UPDATED_EVENT));
  }
}

const queryString = (params = {}) => {
  const search = new URLSearchParams();
  Object.entries(params).forEach(([key, value]) => {
    if (value !== undefined && value !== null && value !== "") search.set(key, String(value));
  });
  const encoded = search.toString();
  return encoded ? `?${encoded}` : "";
};

export const citizenService = {
  dashboard: () => request("/grievances/dashboard", { auth: true }),
  grievances: (params) => request(`/grievances${queryString(params)}`, { auth: true }),
  grievance: (id) => request(`/grievances/${encodeURIComponent(id)}`, { auth: true }),
  createGrievance: (payload) => request("/grievances", { method: "POST", auth: true, body: payload }),
  departments: () => request("/departments?active=true&limit=100"),
  notifications: (params) => request(`/notifications${queryString(params)}`, { auth: true }),
  markNotificationRead: (id) =>
    request(`/notifications/${encodeURIComponent(id)}/read`, { method: "PATCH", auth: true }),
  // Self-service on the citizen's own grievances.
  editGrievance: (id, payload) => request(`/grievances/${encodeURIComponent(id)}/edit`, { method: "PATCH", auth: true, body: payload }),
  withdrawGrievance: (id, reason) => request(`/grievances/${encodeURIComponent(id)}/withdraw`, { method: "POST", auth: true, body: { reason } }),
  reopenGrievance: (id, reason) => request(`/grievances/${encodeURIComponent(id)}/reopen`, { method: "POST", auth: true, body: { reason } }),
  submitFeedback: (id, payload) => request(`/grievances/${encodeURIComponent(id)}/feedback`, { method: "POST", auth: true, body: payload }),
  sendRequest: (id, payload) => request(`/grievances/${encodeURIComponent(id)}/request`, { method: "POST", auth: true, body: payload }),
  receipt: (id) => requestBlob(`/grievances/${encodeURIComponent(id)}/receipt`),
  markAllNotificationsRead: () => request("/notifications/read-all", { method: "POST", auth: true }),
};
