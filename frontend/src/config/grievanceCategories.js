// Category, subcategory and field-limit settings for the new-grievance form (Step 2).
//
// This is the ONE file to edit when categories change. The page reads everything from here.
// CATEGORIES must also exist in backend/utils/grievance-rules.js: the server rejects any other value
// (POST /api/grievances -> "Select a valid category"). If you add a category here, add it there too.
//
// Later this can come from the backend instead: keep the same shape (a list of categories and an object
// of subcategories keyed by category) and only replace the imports in the page.

// Subcategories depend on the chosen category. The backend has no subcategory field yet, so these are
// used by the form only. The order of the keys below is the order of the Category dropdown.
export const SUBCATEGORIES = {
  "Roads and Infrastructure": [
    "Damaged Roads", "Potholes", "Road Construction Delay", "Poor Road Maintenance", "Street Lighting",
    "Footpath Problems", "Drainage Infrastructure", "Bridge / Flyover Issues", "Traffic Infrastructure",
  ],
  "Water Supply": [
    "Irregular Water Supply", "No Water Supply", "Water Leakage", "Contaminated Water", "Low Water Pressure",
    "Pipeline Damage", "Water Connection Issues", "Water Billing Problems",
  ],
  Electricity: [
    "Power Cuts", "Frequent Voltage Fluctuations", "Damaged Electricity Poles", "Streetlight Not Working",
    "Electricity Connection Issues", "Meter Problems", "Electricity Billing Issues", "Transformer Problems",
  ],
  "Sanitation and Waste Management": [
    "Garbage Collection Issues", "Improper Waste Disposal", "Overflowing Dustbins", "Drainage Blockage",
    "Sewerage Problems", "Public Toilet Maintenance", "Unclean Public Areas", "Wastewater Leakage",
  ],
  "Public Health": [
    "Government Hospital Services", "Medical Staff Availability", "Medicine Availability", "Hospital Cleanliness",
    "Ambulance Services", "Public Health Facilities", "Sanitation and Hygiene", "Disease Prevention Services",
  ],
  Education: [
    "Government School Infrastructure", "Teacher Availability", "Scholarship Issues", "Admission Problems",
    "Mid-Day Meal Issues", "School Facilities", "Examination-Related Issues", "Educational Certificate Issues",
  ],
  Transportation: [
    "Public Bus Services", "Bus Route Problems", "Bus Schedule Delays", "Public Transport Facilities",
    "Road Safety", "Traffic Management", "Government Transport Services", "Public Transport Accessibility",
  ],
  "Municipal Services": [
    "Property Tax Issues", "Building Permission", "Birth Certificate", "Death Certificate", "Trade Licence",
    "Municipal Record Corrections", "Public Park Maintenance", "Street Cleaning",
  ],
  "Revenue and Land Administration": [
    "Land Record Errors", "Property Registration", "Mutation Issues", "Survey and Measurement", "Land Disputes",
    "Revenue Certificate Issues", "Encroachment Complaints", "Land Tax Issues",
  ],
  "Social Welfare": [
    "Pension Application Issues", "Pension Payment Delays", "Government Welfare Schemes", "Subsidy Issues",
    "Financial Assistance", "Disability Benefits", "Senior Citizen Services", "Beneficiary Record Corrections",
  ],
  Agriculture: [
    "Crop Damage Assistance", "Irrigation Problems", "Agricultural Subsidies", "Fertiliser Availability",
    "Seed Quality Issues", "Agricultural Electricity", "Farmer Scheme Applications", "Crop Insurance Issues",
  ],
  "Police and Public Safety": [
    "Public Safety Complaints", "Police Service Complaints", "Traffic Safety", "Public Nuisance",
    "Illegal Activities", "Safety Infrastructure", "Emergency Response Issues",
  ],
  "Government Employee Services": [
    "Employee Service Matters", "Salary Payment Issues", "Pension and Retirement Benefits", "Recruitment Issues",
    "Transfer and Posting Issues", "Workplace Grievances",
  ],
  "Other Government Services": [
    "Delayed Government Services", "Application Status Issues", "Certificate and Document Issues",
    "Online Government Portal Problems", "Departmental Service Complaints", "Other Unclassified Issues",
  ],
  Other: ["Other Government-Related Complaint", "Unlisted Issue"],
};

export const CATEGORIES = Object.keys(SUBCATEGORIES);

// Choosing the "Other" category, or one of these subcategories, shows the extra "explain the issue" box.
export const OTHER_CATEGORY = "Other";
export const OTHER_SUBCATEGORIES = ["Other Unclassified Issues", "Other Government-Related Complaint", "Unlisted Issue"];
export const OTHER_DETAILS_MIN = 5;
export const OTHER_DETAILS_MAX = 200;

export const NATURE_OF_GRIEVANCE = [
  "Delay in Government Service",
  "Non-Availability of Government Service",
  "Poor Quality of Service",
  "Negligence",
  "Corruption / Misconduct",
  "Infrastructure Problem",
  "Billing / Payment Issue",
  "Public Safety Concern",
  "Violation of Government Rules",
  "Other",
];

// Field limits. The title and description maximums must stay within the backend limits
// (backend/utils/grievance-input.js: title 5-120, description 20-5000); the server checks them again.
export const TITLE_MIN = 5;
export const TITLE_MAX = 120;
export const DESCRIPTION_MIN = 30;
export const DESCRIPTION_MAX = 2000;

// The incident date cannot be in the future. It also cannot be older than this many years.
export const INCIDENT_MAX_AGE_YEARS = 5;

// The backend treats the department only as the citizen's suggestion (an admin assigns the real one),
// so this is a product choice: true = a department must be identified or picked before moving on.
export const DEPARTMENT_REQUIRED = true;
