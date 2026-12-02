// Category and subcategory choices for the new-grievance form.
//
// CATEGORIES must match backend/utils/grievance-rules.js exactly: the server rejects any other value
// (POST /api/grievances -> "Select a valid category"). If you add a category there, add it here too.
export const CATEGORIES = [
  "Roads and Infrastructure",
  "Water Supply",
  "Electricity",
  "Sanitation",
  "Public Health",
  "Other",
];

export const OTHER_CATEGORY = "Other";

// Subcategories depend on the chosen category. The backend has no subcategory field yet, so this list
// lives only in the browser. Edit it freely: the form reads whatever is here. A category with no entry
// (such as "Other") simply has no subcategory dropdown.
export const SUBCATEGORIES = {
  "Roads and Infrastructure": ["Potholes or damaged road", "Street lighting", "Drainage or waterlogging", "Footpath or bridge", "Illegal encroachment"],
  "Water Supply": ["No water supply", "Low pressure", "Contaminated water", "Pipeline leakage", "Billing issue"],
  Electricity: ["Power outage", "Voltage fluctuation", "Faulty meter", "Billing issue", "Damaged pole or wire"],
  Sanitation: ["Garbage not collected", "Overflowing drain or sewer", "Public toilet maintenance", "Illegal dumping"],
  "Public Health": ["Hospital or clinic service", "Medicine availability", "Disease outbreak or hygiene", "Ambulance service"],
};

export const OTHER_DETAILS_MIN = 5;
export const OTHER_DETAILS_MAX = 200;

// The backend treats the department only as the citizen's suggestion (an admin assigns the real one),
// so this is a product choice: true = the citizen must pick one before moving on.
export const DEPARTMENT_REQUIRED = true;
