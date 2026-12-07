const drafts = new Map();
const failedUploads = new Map();
const LEGACY_DB_NAME = "cms-grievance-uploads";

const fileKey = (file) => `${file.name}:${file.size}:${file.lastModified}`;
const uploadKey = (userId, grievanceId, file) => `${userId}:${grievanceId}:${fileKey(file)}`;

function deleteLegacyDatabase() {
  if (typeof indexedDB === "undefined") return;
  try {
    const request = indexedDB.deleteDatabase(LEGACY_DB_NAME);
    request.onerror = () => console.error("Could not remove previously stored grievance evidence from this browser.");
    request.onblocked = () => console.warn("Close other portal tabs to finish removing previously stored grievance evidence.");
  } catch (error) {
    console.error(`Could not remove previously stored grievance evidence: ${error.message}`);
  }
}

deleteLegacyDatabase();

export const getPendingFiles = (userId) => (userId ? drafts.get(userId) || [] : []);

export function setPendingFiles(userId, files) {
  if (!userId) return;
  if (files.length) drafts.set(userId, files);
  else drafts.delete(userId);
}

export const clearPendingFiles = (userId) => {
  if (userId) drafts.delete(userId);
};

export const clearAllPendingFiles = () => {
  drafts.clear();
  failedUploads.clear();
  deleteLegacyDatabase();
};

export async function saveDraftFiles(userId, files) {
  setPendingFiles(userId, files);
}

export async function getDraftFiles(userId) {
  return getPendingFiles(userId);
}

export async function saveFailedUploads(userId, grievanceId, items) {
  if (!userId || !grievanceId) return;
  items.forEach((item) => {
    failedUploads.set(uploadKey(userId, grievanceId, item.file), {
      ...item,
      kind: "failed",
      userId,
      grievanceId,
    });
  });
}

export async function getFailedUploads(userId, grievanceId) {
  if (!userId || !grievanceId) return [];
  return [...failedUploads.values()].filter(
    (item) => item.userId === userId && item.grievanceId === grievanceId
  );
}

export async function clearFailedUploads(userId, grievanceId) {
  if (!userId || !grievanceId) return;
  for (const [key, item] of failedUploads) {
    if (item.userId === userId && item.grievanceId === grievanceId) failedUploads.delete(key);
  }
}
