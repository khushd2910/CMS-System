// Turns the saved answers of Steps 1-4 into the request the backend accepts, and checks them one last time.
//
// The backend stores wizard answers in structured fields so staff can validate, filter and report on them.
import {
  CATEGORIES, DEPARTMENT_REQUIRED, INCIDENT_MAX_AGE_YEARS, NATURE_OF_GRIEVANCE, OTHER_CATEGORY, OTHER_DETAILS_MIN,
  OTHER_SUBCATEGORIES, SUBCATEGORIES,
} from "../config/grievanceCategories";
import { incidentDateLimits } from "./categoryDepartment";
import { JURISDICTION_STATE, LOCATION_TYPES } from "../config/locationDetails";
import { LOCATIONS } from "../data/locations";
import { validateDescriptionMedia, formatIncidentDate } from "./descriptionMedia";
import { validateLocationDetails } from "./locationDetails";

export const BACKEND_DESCRIPTION_MAX = 5000; // backend/utils/grievance-input.js LIMITS.descriptionMax

export function composeDescription(draft) {
  return String(draft.categoryDepartment?.description || "").trim();
}

// Returns { payload, problems }. problems is a list of { step, message } for anything still missing or invalid;
// step (1-4) says which earlier step fixes it.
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
    if (!/^\d{4}-\d{2}-\d{2}$/.test(category.incidentDate) || Number.isNaN(Date.parse(category.incidentDate))) {
      problems.push({ step: 2, message: "Enter a valid incident date." });
    } else if (category.incidentDate > max) {
      problems.push({ step: 2, message: "The date of incident cannot be in the future." });
    } else if (category.incidentDate < min) {
      problems.push({ step: 2, message: `The date of incident cannot be more than ${INCIDENT_MAX_AGE_YEARS} years ago.` });
    }
  }

  add(4, validateDescriptionMedia({
    title: category.title || "",
    description: category.description || "",
    additionalRemarks: media.additionalRemarks || "",
    expectedResolution: media.expectedResolution || "",
    evidenceDescription: media.evidenceDescription || "",
  }, files));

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
    citizenSnapshot: {
      name: String(personal.fullName || "").trim(),
      email: String(personal.email || "").trim(),
      address: String(personal.address || "").trim(),
    },
    categoryDetails: {
      subcategory: category.subcategory,
      otherDetails: category.otherDetails,
      natureOfGrievance: category.natureOfGrievance,
      incidentDate: category.incidentDate ? formatIncidentDate(category.incidentDate) : undefined,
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
