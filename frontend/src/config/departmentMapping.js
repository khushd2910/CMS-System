// Which department normally handles which category. Edit this file to change the routing; no page code needs to change.
//
// The values are department CODES (the "Code" an admin enters on the Departments screen), never names or ids.
// The page looks each code up among the ACTIVE departments loaded from GET /api/departments, so:
//   - no department is invented: a code that does not exist in the database is simply ignored;
//   - if exactly one listed department exists, it is identified automatically;
//   - if several exist, the citizen chooses between those;
//   - if none exist (or the category has no entry), the citizen sees every active department instead.
//
// A subcategory entry wins over its category entry. Both are optional.
// The codes below are PROPOSALS. Make them match the codes your admin used when creating departments.
export const CATEGORY_DEPARTMENT_CODES = {
  "Roads and Infrastructure": ["PWD"],
  "Water Supply": ["WATER"],
  Electricity: ["ELECTRICITY"],
  "Sanitation and Waste Management": ["SANITATION"],
  "Public Health": ["HEALTH"],
  Education: ["EDUCATION", "EDU"], // "EDU" is the code scripts/seed-demo.js creates
  Transportation: ["TRANSPORT"],
  "Municipal Services": ["MUNICIPAL"],
  "Revenue and Land Administration": ["REVENUE"],
  "Social Welfare": ["WELFARE"],
  Agriculture: ["AGRICULTURE"],
  "Police and Public Safety": ["POLICE"],
  "Government Employee Services": ["PERSONNEL"],
  // "Other Government Services" and "Other" have no entry on purpose: the citizen picks from all departments.
};

// Optional: route one subcategory somewhere different from its category. Shape: { "Category": { "Subcategory": ["CODE"] } }
export const SUBCATEGORY_DEPARTMENT_CODES = {
  "Roads and Infrastructure": {
    "Street Lighting": ["ELECTRICITY", "PWD"],
    "Drainage Infrastructure": ["SANITATION", "PWD"],
  },
  Electricity: {
    "Streetlight Not Working": ["ELECTRICITY", "PWD"],
  },
};
