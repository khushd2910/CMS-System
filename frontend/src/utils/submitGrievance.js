// Turns the saved answers of Steps 1-4 into the request the backend accepts, and checks them one last time.
//
// POST /api/grievances (backend/utils/grievance-input.js) keeps only: title, description, category,
// requestedDepartmentId and location { address, city, state, postalCode }. It has no fields yet for the
// subcategory, nature of grievance, incident date, district, village/ward, locality, landmark, location type,
// extra location details, remarks, expected resolution or evidence description. So that nothing the citizen typed
// is lost, those answers are added under the description as a clearly labelled block that staff can read.
// When the backend gets real fields for them, change buildSubmission() only.
import { CATEGORIES } from "../config/grievanceCategories";
import { validateDescriptionMedia, formatIncidentDate } from "./descriptionMedia";
import { validateLocationDetails } from "./locationDetails";

export const BACKEND_DESCRIPTION_MAX = 5000; // backend/utils/grievance-input.js LIMITS.descriptionMax

const DETAILS_HEADING = "--- Additional details provided by the citizen ---";

export function composeDescription(draft) {
  const category = draft.categoryDepartment || {};
  const location = draft.locationDetails || {};
  const media = draft.descriptionMedia || {};
  const lines = [
    ["Subcategory", category.subcategory],
    ["Other category details", category.otherDetails],
    ["Nature of grievance", category.natureOfGrievance],
    ["Date of incident", formatIncidentDate(category.incidentDate)],
    ["District", location.district],
    ["Village / Ward", location.villageOrWard],
    ["Area / Locality", location.locality],
    ["Landmark", location.landmark],
    ["Location type", location.locationType],
    ["Additional location details", location.additionalDetails],
    ["Expected resolution", media.expectedResolution],
    ["Additional remarks", media.additionalRemarks],
    ["Evidence description", media.evidenceDescription],
  ]
    .filter(([, value]) => String(value || "").trim())
    .map(([label, value]) => `${label}: ${String(value).trim()}`);
  const description = String(category.description || "").trim();
  return lines.length ? `${description}\n\n${DETAILS_HEADING}\n${lines.join("\n")}` : description;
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

  add(4, validateDescriptionMedia({
    title: category.title || "",
    description: category.description || "",
    additionalRemarks: media.additionalRemarks || "",
    expectedResolution: media.expectedResolution || "",
    evidenceDescription: media.evidenceDescription || "",
  }, files));

  // Step 3 already checked the district and taluka against the location list; here we only check they are present.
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
  }, { [location.district || ""]: [location.cityOrTaluka || ""] }));

  const description = composeDescription(draft);
  if (description.length > BACKEND_DESCRIPTION_MAX) {
    problems.push({ step: 4, message: `The description together with your extra details is too long (${description.length} of ${BACKEND_DESCRIPTION_MAX} characters). Shorten the description, remarks or expected resolution.` });
  }

  const payload = {
    title: String(category.title || "").trim(),
    category: category.category,
    description,
    ...(category.departmentId ? { requestedDepartmentId: category.departmentId } : {}),
    location: {
      address: String(location.address || "").trim(),
      city: location.cityOrTaluka,
      state: location.state,
      ...(location.pinCode ? { postalCode: location.pinCode } : {}),
    },
  };
  return { payload, problems };
}
