import { useCallback, useEffect, useState } from "react";
import { clearPendingFiles, clearAllPendingFiles } from "../utils/pendingAttachments";

// Keeps what the citizen typed while they move between the steps of the new-grievance form.
// sessionStorage is used (not localStorage) so the draft disappears when the tab is closed.
// The key includes the user id so one person's draft is never shown to another.
const keyFor = (userId) => `cms.grievanceDraft.${userId}`;

export function clearAllGrievanceDrafts() {
  try {
    for (let index = sessionStorage.length - 1; index >= 0; index -= 1) {
      const key = sessionStorage.key(index);
      if (key?.startsWith("cms.grievanceDraft.")) sessionStorage.removeItem(key);
    }
  } catch { /* Storage may be unavailable. */ }
  clearAllPendingFiles();
}

function read(userId) {
  try {
    return JSON.parse(sessionStorage.getItem(keyFor(userId))) || {};
  } catch {
    return {}; // storage blocked or the value is damaged: start with an empty draft
  }
}

export function newSubmissionKey() {
  return globalThis.crypto?.randomUUID?.() || `submission-${Date.now()}-${Math.random().toString(36).slice(2)}`;
}

export function useGrievanceDraft(userId) {
  const [draft, setDraft] = useState(() => {
    if (!userId) return {};
    const current = read(userId);
    if (current.submissionKey) return current;
    const next = { ...current, submissionKey: newSubmissionKey() };
    try { sessionStorage.setItem(keyFor(userId), JSON.stringify(next)); } catch { /* memory fallback */ }
    return next;
  });

  useEffect(() => {
    if (!userId) return;
    try { sessionStorage.setItem(keyFor(userId), JSON.stringify(draft)); } catch { /* memory fallback */ }
  }, [draft, userId]);

  // Merge one step's answers into the draft, e.g. saveStep("personalDetails", {...}).
  const saveStep = useCallback((step, values) => {
    setDraft((current) => {
      const next = { ...current, [step]: values };
      return next;
    });
  }, []);

  const clearDraft = useCallback(() => {
    try {
      sessionStorage.removeItem(keyFor(userId));
    } catch {
      // Nothing to clean up.
    }
    clearPendingFiles(userId); // files picked in Step 4 are discarded together with the rest of the draft
    setDraft({});
  }, [userId]);

  return { draft, saveStep, clearDraft };
}
