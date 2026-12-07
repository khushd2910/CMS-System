/**
 * Checks and cleans the details a person sends when filing a grievance.
 *
 * The citizen form in the browser already checks these, but anyone can call the API directly,
 * so the SERVER must check them as well. The limits match the form.
 *
 * validateGrievanceInput(body, { canSetPriority })
 *   -> { error: "message" }   when something is wrong (send it back with status 400)
 *   -> { values: {...} }      when everything is fine; ONLY these cleaned fields should be saved
 */
const { CATEGORIES, PRIORITIES } = require("./grievance-rules");
const { LOCATIONS } = require("./location-rules");

const OBJECT_ID_PATTERN = /^[a-f\d]{24}$/i;

const LIMITS = {
    titleMin: 5,
    titleMax: 120,
    descriptionMin: 50,
    descriptionMax: 2000,
};
const INCIDENT_MAX_AGE_YEARS = 5;
const OTHER_DETAILS_MIN = 5;
const OTHER_DETAILS_MAX = 200;
const OTHER_SUBCATEGORIES = ["Other Unclassified Issues", "Other Government-Related Complaint", "Unlisted Issue"];

// The incident address, state, district and city are required by the citizen wizard.
// The PIN code and the additional location fields remain optional.
const LOCATION_FIELDS = { address: 250, city: 100, state: 100, postalCode: 12 };
const CATEGORY_DETAIL_FIELDS = { subcategory: 150, otherDetails: 500, natureOfGrievance: 150, incidentDate: 40 };
const INCIDENT_LOCATION_FIELDS = {
    district: 100, cityOrTaluka: 100, villageOrWard: 100, locality: 100,
    landmark: 100, locationType: 100, additionalDetails: 500,
};
const SUBMISSION_DETAIL_FIELDS = { expectedResolution: 1000, additionalRemarks: 1000, evidenceDescription: 300 };
const IDempotencyKeyPattern = /^[A-Za-z0-9._:-]{16,200}$/;
const NATURES = ["Delay in Government Service", "Non-Availability of Government Service", "Poor Quality of Service", "Negligence", "Corruption / Misconduct", "Infrastructure Problem", "Billing / Payment Issue", "Public Safety Concern", "Violation of Government Rules", "Other"];
const LOCATION_TYPES = ["Residential Area", "Public Place", "Government Office", "Road / Highway", "Commercial Area", "Rural Area", "Other"];
const EMAIL_PATTERN = /^[^\s@]+@[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?(?:\.[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?)*\.[A-Za-z]{2,}$/;
const SUBCATEGORIES = {
    "Roads and Infrastructure": ["Damaged Roads", "Potholes", "Road Construction Delay", "Poor Road Maintenance", "Street Lighting", "Footpath Problems", "Drainage Infrastructure", "Bridge / Flyover Issues", "Traffic Infrastructure"],
    "Water Supply": ["Irregular Water Supply", "No Water Supply", "Water Leakage", "Contaminated Water", "Low Water Pressure", "Pipeline Damage", "Water Connection Issues", "Water Billing Problems"],
    Electricity: ["Power Cuts", "Frequent Voltage Fluctuations", "Damaged Electricity Poles", "Streetlight Not Working", "Electricity Connection Issues", "Meter Problems", "Electricity Billing Issues", "Transformer Problems"],
    "Sanitation and Waste Management": ["Garbage Collection Issues", "Improper Waste Disposal", "Overflowing Dustbins", "Drainage Blockage", "Sewerage Problems", "Public Toilet Maintenance", "Unclean Public Areas", "Wastewater Leakage"],
    "Public Health": ["Government Hospital Services", "Medical Staff Availability", "Medicine Availability", "Hospital Cleanliness", "Ambulance Services", "Public Health Facilities", "Sanitation and Hygiene", "Disease Prevention Services"],
    Education: ["Government School Infrastructure", "Teacher Availability", "Scholarship Issues", "Admission Problems", "Mid-Day Meal Issues", "School Facilities", "Examination-Related Issues", "Educational Certificate Issues"],
    Transportation: ["Public Bus Services", "Bus Route Problems", "Bus Schedule Delays", "Public Transport Facilities", "Road Safety", "Traffic Management", "Government Transport Services", "Public Transport Accessibility"],
    "Municipal Services": ["Property Tax Issues", "Building Permission", "Birth Certificate", "Death Certificate", "Trade Licence", "Municipal Record Corrections", "Public Park Maintenance", "Street Cleaning"],
    "Revenue and Land Administration": ["Land Record Errors", "Property Registration", "Mutation Issues", "Survey and Measurement", "Land Disputes", "Revenue Certificate Issues", "Encroachment Complaints", "Land Tax Issues"],
    "Social Welfare": ["Pension Application Issues", "Pension Payment Delays", "Government Welfare Schemes", "Subsidy Issues", "Financial Assistance", "Disability Benefits", "Senior Citizen Services", "Beneficiary Record Corrections"],
    Agriculture: ["Crop Damage Assistance", "Irrigation Problems", "Agricultural Subsidies", "Fertiliser Availability", "Seed Quality Issues", "Agricultural Electricity", "Farmer Scheme Applications", "Crop Insurance Issues"],
    "Police and Public Safety": ["Public Safety Complaints", "Police Service Complaints", "Traffic Safety", "Public Nuisance", "Illegal Activities", "Safety Infrastructure", "Emergency Response Issues"],
    "Government Employee Services": ["Employee Service Matters", "Salary Payment Issues", "Pension and Retirement Benefits", "Recruitment Issues", "Transfer and Posting Issues", "Workplace Grievances"],
    "Other Government Services": ["Delayed Government Services", "Application Status Issues", "Certificate and Document Issues", "Online Government Portal Problems", "Departmental Service Complaints", "Other Unclassified Issues"],
    Other: ["Other Government-Related Complaint", "Unlisted Issue"],
};

const isPlainObject = (value) => Boolean(value) && typeof value === "object" && !Array.isArray(value);

const cleanTextFields = (source, fields, label) => {
    if (source === undefined || source === null) return { value: undefined };
    if (!isPlainObject(source)) return { error: `${label} must be an object.` };
    const value = {};
    for (const [field, maxLength] of Object.entries(fields)) {
        const raw = source[field];
        if (raw === undefined || raw === null || raw === "") continue;
        if (typeof raw !== "string") return { error: `${label} ${field} must be text.` };
        const text = raw.trim();
        if (text.length > maxLength) return { error: `${label} ${field} must be ${maxLength} characters or fewer.` };
        if (text) value[field] = text;
    }
    return { value: Object.keys(value).length ? value : undefined };
};

const parseIncidentDate = (value) => {
    let isoDate = value;
    const humanDate = /^(\d{2}) (Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec) (\d{4})$/.exec(value);
    if (humanDate) {
        const month = {
            Jan: "01", Feb: "02", Mar: "03", Apr: "04", May: "05", Jun: "06",
            Jul: "07", Aug: "08", Sep: "09", Oct: "10", Nov: "11", Dec: "12",
        }[humanDate[2]];
        isoDate = `${humanDate[3]}-${month}-${humanDate[1]}`;
    }

    if (!/^\d{4}-\d{2}-\d{2}$/.test(isoDate)) return null;
    const date = new Date(`${isoDate}T00:00:00.000Z`);
    if (Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== isoDate) return null;
    return isoDate;
};

const incidentDateLimits = (now = new Date()) => {
    const parts = Object.fromEntries(
        new Intl.DateTimeFormat("en-CA", {
            timeZone: "Asia/Kolkata",
            year: "numeric",
            month: "2-digit",
            day: "2-digit",
        })
            .formatToParts(now)
            .filter(({ type }) => ["year", "month", "day"].includes(type))
            .map(({ type, value }) => [type, value])
    );
    const today = `${parts.year}-${parts.month}-${parts.day}`;
    const oldestYear = Number(parts.year) - INCIDENT_MAX_AGE_YEARS;
    const month = Number(parts.month);
    const day = Number(parts.day);
    const oldestMonthDay = Math.min(day, new Date(Date.UTC(oldestYear, month, 0)).getUTCDate());
    const oldest = `${oldestYear}-${parts.month}-${String(oldestMonthDay).padStart(2, "0")}`;
    return { today, oldest };
};

const validateGrievanceInput = (body, { canSetPriority = false } = {}) => {
    if (!isPlainObject(body)) {
        return { error: "Grievance details are required." };
    }

    // typeof check first: a title like { "$gt": "" } must never reach the database as an object.
    if (typeof body.title !== "string") return { error: "Title is required." };
    const title = body.title.trim();
    if (title.length < LIMITS.titleMin) return { error: `Title must be at least ${LIMITS.titleMin} characters.` };
    if (title.length > LIMITS.titleMax) return { error: `Title must be ${LIMITS.titleMax} characters or fewer.` };

    if (typeof body.description !== "string") return { error: "Description is required." };
    const description = body.description.trim();
    if (description.length < LIMITS.descriptionMin) {
        return { error: `Please describe the issue in at least ${LIMITS.descriptionMin} characters.` };
    }
    if (description.length > LIMITS.descriptionMax) {
        return { error: `Description must be ${LIMITS.descriptionMax} characters or fewer.` };
    }

    if (typeof body.category !== "string" || !CATEGORIES.includes(body.category.trim())) {
        return { error: "Select a valid category for this grievance." };
    }

    const values = { title, description, category: body.category.trim() };

    if (body.categoryDetails?.subcategory !== undefined) {
        const subcategory = body.categoryDetails.subcategory;
        if (typeof subcategory !== "string" || !SUBCATEGORIES[values.category]?.includes(subcategory.trim())) {
            return { error: "Selected subcategory is not valid for this category." };
        }
    }
    if (body.categoryDetails?.natureOfGrievance !== undefined && !NATURES.includes(body.categoryDetails.natureOfGrievance)) {
        return { error: "Selected nature of grievance is invalid." };
    }

    for (const [source, fields, label, target] of [
        [body.categoryDetails, CATEGORY_DETAIL_FIELDS, "Category details", "categoryDetails"],
        [body.incidentLocation, INCIDENT_LOCATION_FIELDS, "Incident location", "incidentLocation"],
        [body.submissionDetails, SUBMISSION_DETAIL_FIELDS, "Submission details", "submissionDetails"],
    ]) {
        const result = cleanTextFields(source, fields, label);
        if (result.error) return { error: result.error };
        if (result.value) values[target] = result.value;
    }

    const categoryDetails = values.categoryDetails || {};
    if (categoryDetails.incidentDate) {
        const incidentDate = parseIncidentDate(categoryDetails.incidentDate);
        if (!incidentDate) return { error: "Incident date must be a valid calendar date." };
        const limits = incidentDateLimits();
        if (incidentDate > limits.today) return { error: "Incident date cannot be in the future." };
        if (incidentDate < limits.oldest) {
            return { error: `Incident date cannot be more than ${INCIDENT_MAX_AGE_YEARS} years old.` };
        }
        categoryDetails.incidentDate = incidentDate;
    }
    if (values.category === "Other" || OTHER_SUBCATEGORIES.includes(categoryDetails.subcategory)) {
        const otherDetails = categoryDetails.otherDetails || "";
        if (otherDetails.length < OTHER_DETAILS_MIN) {
            return { error: `Please explain the issue in at least ${OTHER_DETAILS_MIN} characters.` };
        }
        if (otherDetails.length > OTHER_DETAILS_MAX) {
            return { error: `The explanation must be ${OTHER_DETAILS_MAX} characters or fewer.` };
        }
    }

    const incidentLocation = values.incidentLocation;
    if (!incidentLocation?.district || !incidentLocation.cityOrTaluka) {
        return { error: "Select the incident district and city or taluka." };
    }
    const districts = LOCATIONS.Gujarat;
    if (!districts[incidentLocation.district]) return { error: "Incident district is not valid." };
    if (!districts[incidentLocation.district].includes(incidentLocation.cityOrTaluka)) {
        return { error: "Incident city or taluka is not valid for the district." };
    }
    if (incidentLocation.locationType && !LOCATION_TYPES.includes(incidentLocation.locationType)) {
        return { error: "Incident location type is not valid." };
    }

    if (body.citizenSnapshot !== undefined && body.citizenSnapshot !== null) {
        const snapshot = body.citizenSnapshot;
        if (!isPlainObject(snapshot)) return { error: "Citizen details must be an object." };
        for (const field of ["name", "email", "address"]) {
            if (snapshot[field] !== undefined && typeof snapshot[field] !== "string") {
                return { error: `Citizen ${field} must be text.` };
            }
        }
        const name = (snapshot.name || "").trim();
        const email = (snapshot.email || "").trim().toLowerCase();
        const address = (snapshot.address || "").trim();
        if (!name || name.length > 120 || !/\p{L}/u.test(name)) return { error: "Citizen name is invalid." };
        if (!EMAIL_PATTERN.test(email) || email.length > 254) return { error: "Citizen email is invalid." };
        if (address.length > 500) return { error: "Citizen address must be 500 characters or fewer." };
        values.citizenSnapshot = { name, email, ...(address ? { address } : {}) };
    }

    if (!isPlainObject(body.declarations) || body.declarations.truth !== true || body.declarations.review !== true) {
        return { error: "Both declarations must be accepted before submission." };
    }
    values.declarations = { truth: true, review: true };

    if (body.idempotencyKey !== undefined) {
        if (typeof body.idempotencyKey !== "string" || !IDempotencyKeyPattern.test(body.idempotencyKey)) {
            return { error: "Submission key is invalid." };
        }
        values.idempotencyKey = body.idempotencyKey;
    }

    if (!isPlainObject(body.location)) return { error: "Incident address is required." };
    const location = {};
    for (const [field, maxLength] of Object.entries(LOCATION_FIELDS)) {
        const raw = body.location[field];
        if (raw === undefined || raw === null || raw === "") continue;
        if (typeof raw !== "string") return { error: `Location ${field} must be text.` };
        const text = raw.trim();
        if (text.length > maxLength) {
            return { error: `Location ${field} must be ${maxLength} characters or fewer.` };
        }
        if (text) location[field] = text;
    }
    if (!location.address || location.address.length < 10) {
        return { error: "Incident address must be at least 10 characters." };
    }
    if (location.state !== "Gujarat") return { error: "Location state is not supported." };
    if (location.city !== incidentLocation.cityOrTaluka) {
        return { error: "Location city or taluka must match the incident location." };
    }
    if (location.postalCode !== undefined && !/^[1-9]\d{5}$/.test(location.postalCode)) {
        return { error: "Location postal code must be a valid 6-digit PIN." };
    }
    // Only the four fields above are kept; anything else in the location is dropped.
    values.location = location;

    if (body.requestedDepartmentId !== undefined && body.requestedDepartmentId !== null && body.requestedDepartmentId !== "") {
        if (typeof body.requestedDepartmentId !== "string" || !OBJECT_ID_PATTERN.test(body.requestedDepartmentId)) {
            return { error: "Selected department is not valid." };
        }
        values.requestedDepartmentId = body.requestedDepartmentId;
    }

    // Priority is staff-only. A citizen's value is ignored (the grievance starts as "medium").
    if (canSetPriority && body.priority !== undefined) {
        if (!PRIORITIES.includes(body.priority)) return { error: "Invalid grievance priority." };
        values.priority = body.priority;
    }

    return { values };
};

module.exports = { validateGrievanceInput, incidentDateLimits, LIMITS, LOCATION_FIELDS };
