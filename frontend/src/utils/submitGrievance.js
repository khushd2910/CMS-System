// Turns the saved answers of Steps 1-4 into the request the backend accepts, and checks them one last time.
//
// The backend stores wizard answers in structured fields so staff can validate, filter and report on them.
import {
  CATEGORIES, DEPARTMENT_REQUIRED, INCIDENT_MAX_AGE_YEARS, NATURE_OF_GRIEVANCE, OTHER_CATEGORY, OTHER_DETAILS_MIN,
  OTHER_SUBCATEGORIES, SUBCATEGORIES,
} from "../config/grievanceCategories";
import { incidentDateLimits, isValidDateInput } from "./categoryDepartment";
import { JURISDICTION_STATE } from "../config/locationDetails";
import { LOCATIONS } from "../data/locations";
import { validateDescriptionMedia } from "./descriptionMedia";
import { validateLocationDetails } from "./locationDetails";

export const BACKEND_DESCRIPTION_MAX = 2000; // backend/utils/grievance-input.js LIMITS.descriptionMax

export function composeDescription(draft) {
  // The description is written in Step 4. Older drafts kept it under Step 2, so fall back to that.
  return String(draft.descriptionMedia?.description ?? draft.categoryDepartment?.description ?? "").trim();
}

// Returns { payload, problems }. problems is a list of { step, message } for anything still missing or invalid;
// step (1-4) says which earlier step fixes it (the title belongs to Step 2, the description to Step 4).
export function buildSubmission(draft, files) {
  const personal = draft.personalDetails || {};
  const category = draft.categoryDepartment || {};
  const location = draft.locationDetails || {};
  const media = draft.descriptionMedia || {};
  const problems = [];
  const add = (step, found) => Object.values(found).forEach((message) => problems.push({ step, message }));

  if (!String(personal.fullName || "").trim()) problems.push({ step: 1, message: "Your name is missing." });
  if (!String(personal.email || "").trim()) problems.push({ step: 1, message: "Your email address is missing." });

  if (!CATEGORIES.includes(category.category)) problems.push({ step: 2, message: "Select a grievance category." });
  const validSubcategories = SUBCATEGORIES[category.category] || [];
  if (category.subcategory && !validSubcategories.includes(category.subcategory)) {
    problems.push({ step: 2, message: "Select a valid subcategory for the chosen category." });
  }
  if (category.natureOfGrievance && !NATURE_OF_GRIEVANCE.includes(category.natureOfGrievance)) {
    problems.push({ step: 2, message: "Select a valid nature of grievance." });
  }
  if (DEPARTMENT_REQUIRED && !String(category.departmentId || "").trim()) {
    problems.push({ step: 2, message: "Select the concerned department." });
  }
  if (category.category === OTHER_CATEGORY || OTHER_SUBCATEGORIES.includes(category.subcategory)) {
    if (String(category.otherDetails || "").trim().length < OTHER_DETAILS_MIN) {
      problems.push({ step: 2, message: `Briefly explain the issue (at least ${OTHER_DETAILS_MIN} characters).` });
    }
  }
  if (category.incidentDate) {
    const { min, max } = incidentDateLimits();
    if (!isValidDateInput(category.incidentDate)) {
      problems.push({ step: 2, message: "Enter a valid incident date." });
    } else if (category.incidentDate > max) {
      problems.push({ step: 2, message: "The date of incident cannot be in the future." });
    } else if (category.incidentDate < min) {
      problems.push({ step: 2, message: `The date of incident cannot be more than ${INCIDENT_MAX_AGE_YEARS} years ago.` });
    }
  }

  // The title is typed in Step 2; the description, remarks, expected resolution, evidence text and files are Step 4.
  // Each message must point at the step that really has the field, or the "Edit step" link is a dead end.
  const mediaProblems = validateDescriptionMedia({
    title: category.title || "",
    description: composeDescription(draft),
    additionalRemarks: media.additionalRemarks || "",
    expectedResolution: media.expectedResolution || "",
    evidenceDescription: media.evidenceDescription || "",
  }, files);
  Object.entries(mediaProblems).forEach(([field, message]) => {
    problems.push({ step: field === "title" ? 2 : 4, message });
  });

  // Re-check against the canonical location list, never a list reconstructed from the draft itself.
  add(3, validateLocationDetails({
    district: location.district || "",
    cityOrTaluka: location.cityOrTaluka || "",
    villageOrWard: location.villageOrWard || "",
    locality: location.locality || "",
    address: location.address || "",
    pinCode: location.pinCode || "",
    landmark: location.landmark || "",
    additionalDetails: location.additionalDetails || "",
    locationType: location.locationType || "",
  }, LOCATIONS[JURISDICTION_STATE] || {}));

  const description = composeDescription(draft);
  if (description.length > BACKEND_DESCRIPTION_MAX) {
    problems.push({ step: 4, message: `The description is too long (${description.length} of ${BACKEND_DESCRIPTION_MAX} characters). Shorten the description.` });
  }

  const payload = {
    title: String(category.title || "").trim(),
    category: category.category,
    description,
    ...(category.departmentId ? { requestedDepartmentId: category.departmentId } : {}),
    // The residential address confirmed in Step 1 (kept on this grievance only; the profile is not changed).
    ...(String(personal.address || "").trim() ? { citizenAddress: String(personal.address).trim() } : {}),
    // Files upload after the grievance is saved. If the files were lost on reload, the number the citizen chose in
    // Step 4 is still sent, so the portal can say later that files are missing.
    attachmentCount: Math.min(5, Math.max(files?.length || 0, Number(media.attachmentCount) || 0)),
    categoryDetails: {
      subcategory: category.subcategory,
      otherDetails: category.otherDetails,
      natureOfGrievance: category.natureOfGrievance,
      incidentDate: category.incidentDate || undefined,
    },
    incidentLocation: {
      district: location.district,
      cityOrTaluka: location.cityOrTaluka,
      villageOrWard: location.villageOrWard,
      locality: location.locality,
      landmark: location.landmark,
      locationType: location.locationType,
      additionalDetails: location.additionalDetails,
    },
    submissionDetails: {
      expectedResolution: media.expectedResolution,
      additionalRemarks: media.additionalRemarks,
      evidenceDescription: media.evidenceDescription,
    },
    idempotencyKey: draft.submissionKey,
    location: {
      address: String(location.address || "").trim(),
      city: location.cityOrTaluka,
      state: location.state,
      ...(location.pinCode ? { postalCode: location.pinCode } : {}),
    },
  };
  return { payload, problems };
}
