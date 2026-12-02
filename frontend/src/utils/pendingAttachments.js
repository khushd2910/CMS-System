// Holds the files a citizen picked in Step 4 until the grievance is submitted in Step 5.
//
// The backend can only accept a file for a grievance that already exists (POST /api/grievances/:id/attachments),
// so nothing is uploaded in Step 4. A File cannot be saved in sessionStorage either, so the files wait here, in
// the browser's memory, per signed-in citizen. They survive moving between steps but not a page reload.
const store = new Map();

export const getPendingFiles = (userId) => (userId ? store.get(userId) || [] : []);

export function setPendingFiles(userId, files) {
  if (!userId) return;
  if (files.length) store.set(userId, files);
  else store.delete(userId);
}

export const clearPendingFiles = (userId) => {
  if (userId) store.delete(userId);
};
