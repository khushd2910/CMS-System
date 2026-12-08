// Helpers for Step 4 (Description & Media): checking the written answers and the chosen files.
import {
  DESCRIPTION_MAX,
  DESCRIPTION_MIN,
  EVIDENCE_DESCRIPTION_MAX,
  EXPECTED_RESOLUTION_MAX,
  REMARKS_MAX,
  TITLE_MAX,
  TITLE_MIN,
} from "../config/descriptionMedia";
import { MAX_FILES_ON_NEW_GRIEVANCE, checkAttachmentFile, fileMimeType, isVideoType, isWordType } from "./attachmentRules";

export const isImageFile = (file) => fileMimeType(file).startsWith("image/");
export const isVideoFile = (file) => isVideoType(fileMimeType(file));
export const isWordFile = (file) => isWordType(fileMimeType(file));
export const isDocumentFile = (file) => fileMimeType(file) === "application/pdf" || isWordFile(file);

// "2026-12-02" -> "02 Dec 2026" (read by hand so the browser's time zone cannot shift the day).
export function formatIncidentDate(value) {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value || "");
  if (!match) return "";
  const months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  return `${match[3]} ${months[Number(match[2]) - 1]} ${match[1]}`;
}

export function validateDescriptionMedia(form, files, { validateCore = true, validateDescription = true } = {}) {
  const found = {};
  if (validateCore) {
    const title = form.title.trim();
    if (!title) found.title = "Enter a title for your grievance.";
    else if (title.length < TITLE_MIN) found.title = `The title must be at least ${TITLE_MIN} characters.`;
    else if (title.length > TITLE_MAX) found.title = `The title must be ${TITLE_MAX} characters or fewer.`;
  }
  if (validateDescription) {
    const description = String(form.description || "").trim();
    if (!description) found.description = "Describe your grievance in detail.";
    else if (description.length < DESCRIPTION_MIN) found.description = `Please give more detail (at least ${DESCRIPTION_MIN} characters).`;
    else if (description.length > DESCRIPTION_MAX) found.description = `The description must be ${DESCRIPTION_MAX} characters or fewer.`;
  }

  if (form.additionalRemarks.trim().length > REMARKS_MAX) found.additionalRemarks = `Use ${REMARKS_MAX} characters or fewer.`;
  if (form.expectedResolution.trim().length > EXPECTED_RESOLUTION_MAX) found.expectedResolution = `Use ${EXPECTED_RESOLUTION_MAX} characters or fewer.`;
  if (form.evidenceDescription.trim().length > EVIDENCE_DESCRIPTION_MAX) found.evidenceDescription = `Use ${EVIDENCE_DESCRIPTION_MAX} characters or fewer.`;

  if (files.length > MAX_FILES_ON_NEW_GRIEVANCE) found.files = `You can attach up to ${MAX_FILES_ON_NEW_GRIEVANCE} files.`;
  else {
    const problem = files.map(checkAttachmentFile).find(Boolean);
    if (problem) found.files = problem;
  }
  return found;
}
