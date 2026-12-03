// Holds the files a citizen picked in Step 4 until the grievance is submitted in Step 5.
//
// The backend can only accept a file for a grievance that already exists (POST /api/grievances/:id/attachments),
// so nothing is uploaded in Step 4. A File cannot be saved in sessionStorage either, so the files wait here, in
// the browser's memory, per signed-in citizen. Failed post-submit files are also copied to IndexedDB.
const store = new Map();
const DB_NAME = "cms-grievance-uploads";
const STORE_NAME = "failed";

function openDatabase() {
  if (typeof indexedDB === "undefined") return Promise.reject(new Error("IndexedDB unavailable"));
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, 1);
    request.onupgradeneeded = () => request.result.createObjectStore(STORE_NAME, { keyPath: "key" });
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

export const getPendingFiles = (userId) => (userId ? store.get(userId) || [] : []);

export function setPendingFiles(userId, files) {
  if (!userId) return;
  if (files.length) store.set(userId, files);
  else store.delete(userId);
  void saveDraftFiles(userId, files);
}

export const clearPendingFiles = (userId) => {
  if (userId) {
    store.delete(userId);
    void clearStoredDraftFiles(userId);
  }
};

export const clearAllPendingFiles = () => {
  store.clear();
  void clearAllStoredDraftFiles();
};

const uploadKey = (userId, grievanceId, file) => `${userId}:${grievanceId}:${file.name}:${file.size}:${file.lastModified}`;
const draftKey = (userId, file) => `draft:${userId}:${file.name}:${file.size}:${file.lastModified}`;

export async function saveDraftFiles(userId, files) {
  if (!userId) return;
  try {
    const db = await openDatabase();
    const transaction = db.transaction(STORE_NAME, "readwrite");
    const objectStore = transaction.objectStore(STORE_NAME);
    const existing = objectStore.getAll();
    existing.onsuccess = () => {
      existing.result.filter((item) => item.kind === "draft" && item.userId === userId).forEach((item) => objectStore.delete(item.key));
      files.forEach((file) => objectStore.put({ key: draftKey(userId, file), kind: "draft", userId, file }));
    };
    await new Promise((resolve, reject) => { transaction.oncomplete = resolve; transaction.onerror = () => reject(transaction.error); });
    db.close();
  } catch { /* Memory storage remains the fallback for this visit. */ }
}

export async function getDraftFiles(userId) {
  if (!userId) return [];
  try {
    const db = await openDatabase();
    const records = await new Promise((resolve, reject) => {
      const request = db.transaction(STORE_NAME).objectStore(STORE_NAME).getAll();
      request.onsuccess = () => resolve(request.result.filter((item) => item.kind === "draft" && item.userId === userId).map((item) => item.file));
      request.onerror = () => reject(request.error);
    });
    db.close();
    return records;
  } catch { return []; }
}

async function clearStoredDraftFiles(userId) {
  try {
    const db = await openDatabase();
    const transaction = db.transaction(STORE_NAME, "readwrite");
    const objectStore = transaction.objectStore(STORE_NAME);
    const request = objectStore.getAll();
    request.onsuccess = () => request.result.filter((item) => item.kind === "draft" && item.userId === userId).forEach((item) => objectStore.delete(item.key));
    await new Promise((resolve) => { transaction.oncomplete = resolve; transaction.onerror = resolve; });
    db.close();
  } catch { /* Best-effort cleanup. */ }
}

async function clearAllStoredDraftFiles() {
  try {
    const db = await openDatabase();
    const transaction = db.transaction(STORE_NAME, "readwrite");
    const objectStore = transaction.objectStore(STORE_NAME);
    const request = objectStore.getAll();
    request.onsuccess = () => request.result.filter((item) => item.kind === "draft").forEach((item) => objectStore.delete(item.key));
    await new Promise((resolve) => { transaction.oncomplete = resolve; transaction.onerror = resolve; });
    db.close();
  } catch { /* Best-effort cleanup. */ }
}

export async function saveFailedUploads(userId, grievanceId, items) {
  if (!userId || !grievanceId) return;
  try {
    const db = await openDatabase();
    const transaction = db.transaction(STORE_NAME, "readwrite");
    const objectStore = transaction.objectStore(STORE_NAME);
    items.forEach((item) => objectStore.put({ ...item, key: uploadKey(userId, grievanceId, item.file), kind: "failed", userId, grievanceId }));
    await new Promise((resolve, reject) => { transaction.oncomplete = resolve; transaction.onerror = () => reject(transaction.error); });
    db.close();
  } catch { /* The in-memory retry path still works for this visit. */ }
}

export async function getFailedUploads(userId, grievanceId) {
  if (!userId || !grievanceId) return [];
  try {
    const db = await openDatabase();
    const records = await new Promise((resolve, reject) => {
      const request = db.transaction(STORE_NAME).objectStore(STORE_NAME).getAll();
      request.onsuccess = () => resolve(request.result.filter((item) => (item.kind || "failed") === "failed" && item.userId === userId && item.grievanceId === grievanceId));
      request.onerror = () => reject(request.error);
    });
    db.close();
    return records;
  } catch { return []; }
}

export async function clearFailedUploads(userId, grievanceId) {
  if (!userId || !grievanceId) return;
  try {
    const db = await openDatabase();
    const transaction = db.transaction(STORE_NAME, "readwrite");
    const objectStore = transaction.objectStore(STORE_NAME);
    const request = objectStore.getAll();
    request.onsuccess = () => request.result
      .filter((item) => item.userId === userId && item.grievanceId === grievanceId)
      .forEach((item) => objectStore.delete(item.key));
    await new Promise((resolve) => { transaction.oncomplete = resolve; transaction.onerror = resolve; });
    db.close();
  } catch { /* Best-effort persistence only. */ }
}
