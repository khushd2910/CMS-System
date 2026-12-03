import { request } from "./apiClient";

// What is live right now for the signed-in person (or for a visitor with no login).
// The server decides which announcements that is; nothing here filters by role.
export const announcementService = {
  active: (limit = 5) => request(`/announcements?limit=${encodeURIComponent(limit)}`, { auth: true }),
};
