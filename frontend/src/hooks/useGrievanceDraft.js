import { useCallback, useState } from "react";
import { clearPendingFiles } from "../utils/pendingAttachments";

// Keeps what the citizen typed while they move between the steps of the new-grievance form.
// sessionStorage is used (not localStorage) so the draft disappears when the tab is closed.
// The key includes the user id so one person's draft is never shown to another.
const keyFor = (userId) => `cms.grievanceDraft.${userId}`;

function read(userId) {
  try {
    return JSON.parse(sessionStorage.getItem(keyFor(userId))) || {};
  } catch {
    return {}; // storage blocked or the value is damaged: start with an empty draft
  }
}

export function useGrievanceDraft(userId) {
  const [draft, setDraft] = useState(() => (userId ? read(userId) : {}));

  // Merge one step's answers into the draft, e.g. saveStep("personalDetails", {...}).
  const saveStep = useCallback((step, values) => {
    setDraft((current) => {
      const next = { ...current, [step]: values };
      try {
        sessionStorage.setItem(keyFor(userId), JSON.stringify(next));
      } catch {
        // If storage is blocked the draft still lives in memory for this visit.
      }
      return next;
    });
  }, [userId]);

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
