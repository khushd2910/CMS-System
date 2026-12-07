import { request } from "./apiClient";

// Open (no login) endpoints used by the public home page.
export const publicService = {
  // { totalGrievances, resolvedGrievances, pendingGrievances, departments, generatedAt } - counts only.
  stats: () => request("/public/stats"),
  submitContactMessage: (payload) => request("/contact", { method: "POST", body: payload }),
};
