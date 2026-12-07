// Helpers for Step 2 (Category & Department): finding the department and checking the answers.
import {
  CATEGORIES,
  DEPARTMENT_REQUIRED,
  DESCRIPTION_MAX,
  DESCRIPTION_MIN,
  INCIDENT_MAX_AGE_YEARS,
  NATURE_OF_GRIEVANCE,
  OTHER_CATEGORY,
  OTHER_DETAILS_MIN,
  OTHER_SUBCATEGORIES,
  SUBCATEGORIES,
  TITLE_MAX,
  TITLE_MIN,
} from "../config/grievanceCategories";
import { CATEGORY_DEPARTMENT_CODES, SUBCATEGORY_DEPARTMENT_CODES } from "../config/departmentMapping";

const pad = (number) => String(number).padStart(2, "0");

// "YYYY-MM-DD" for a date, in the browser's own time zone (what <input type="date"> uses).
export const toDateInputValue = (date) => `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;

export function isValidDateInput(value) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T00:00:00.000Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

export function incidentDateLimits(now = new Date()) {
  const oldest = new Date(now.getFullYear() - INCIDENT_MAX_AGE_YEARS, now.getMonth(), now.getDate());
  return { min: toDateInputValue(oldest), max: toDateInputValue(now) };
}

export const isOtherSelection = (category, subcategory) =>
  category === OTHER_CATEGORY || OTHER_SUBCATEGORIES.includes(subcategory);

// Departments that normally handle this category/subcategory, taken from the REAL department records.
// Returns { mode, candidates }:
//   "auto"   one department matched      -> show it as identified
//   "choose" several matched              -> the citizen picks between them
//   "all"    nothing matched / no mapping -> the citizen picks from every active department
export function resolveDepartments(category, subcategory, departments) {
  const codes = SUBCATEGORY_DEPARTMENT_CODES[category]?.[subcategory] || CATEGORY_DEPARTMENT_CODES[category] || [];
  const wanted = codes.map((code) => String(code).trim().toUpperCase());
  const matched = departments.filter((department) => wanted.includes(String(department.code || "").trim().toUpperCase()));
  if (matched.length === 1) return { mode: "auto", candidates: matched };
  if (matched.length > 1) return { mode: "choose", candidates: matched };
  return { mode: "all", candidates: departments };
}

export function validateCategoryDepartment(form, { departments, candidates }) {
  const found = {};
  const subcategories = SUBCATEGORIES[form.category] || [];

  const title = form.title.trim();
  if (!title) found.title = "Enter a title for your grievance.";
  else if (title.length < TITLE_MIN) found.title = `The title must be at least ${TITLE_MIN} characters.`;
  else if (title.length > TITLE_MAX) found.title = `The title must be ${TITLE_MAX} characters or fewer.`;

  if (!form.category) found.category = "Select a grievance category.";
  else if (!CATEGORIES.includes(form.category)) found.category = "Select a category from the list.";

  if (form.subcategory && !subcategories.includes(form.subcategory)) found.subcategory = "Select a subcategory from the list.";

  if (form.natureOfGrievance && !NATURE_OF_GRIEVANCE.includes(form.natureOfGrievance)) {
    found.natureOfGrievance = "Select the nature of grievance from the list.";
  }

  if (isOtherSelection(form.category, form.subcategory) && form.otherDetails.trim().length < OTHER_DETAILS_MIN) {
    found.otherDetails = `Briefly explain the issue (at least ${OTHER_DETAILS_MIN} characters).`;
  }

  if (DEPARTMENT_REQUIRED && departments.length > 0) {
    if (!form.departmentId) found.departmentId = "Select the concerned department.";
    else if (!candidates.some((item) => item._id === form.departmentId)) found.departmentId = "Select a department from the list.";
  }

  const description = form.description.trim();
  if (!description) found.description = "Describe your grievance.";
  else if (description.length < DESCRIPTION_MIN) found.description = `Please give more detail (at least ${DESCRIPTION_MIN} characters).`;
  else if (description.length > DESCRIPTION_MAX) found.description = `The description must be ${DESCRIPTION_MAX} characters or fewer.`;

  if (form.incidentDate) {
    const { min, max } = incidentDateLimits();
    if (!isValidDateInput(form.incidentDate)) found.incidentDate = "Enter a valid date.";
    else if (form.incidentDate > max) found.incidentDate = "The date of incident cannot be in the future.";
    else if (form.incidentDate < min) found.incidentDate = `The date of incident cannot be more than ${INCIDENT_MAX_AGE_YEARS} years ago.`;
  }
  return found;
}
