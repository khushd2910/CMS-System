import { request } from "./apiClient";

// Open (no login) endpoints used by the public home page.
export const publicService = {
  // { totalGrievances, resolvedGrievances, pendingGrievances, departments, generatedAt } - counts only.
  stats: () => request("/public/stats"),
  // Track without signing in: needs the reference number AND the e-mail used for the grievance.
  track: ({ referenceNumber, email }) => request("/public/track", { method: "POST", body: { referenceNumber, email } }),
  submitContactMessage: (payload) => request("/contact", { method: "POST", body: payload }),
};
