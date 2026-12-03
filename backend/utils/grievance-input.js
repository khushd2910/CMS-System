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
const { LOCATIONS, PIN_PREFIXES } = require("./location-rules");

const OBJECT_ID_PATTERN = /^[a-f\d]{24}$/i;

const LIMITS = {
    titleMin: 5,
    titleMax: 120,
    descriptionMin: 50,
    descriptionMax: 5000,
};

// Optional location fields and the longest text each one may hold.
const LOCATION_FIELDS = { address: 250, city: 100, state: 100, postalCode: 12 };
const CATEGORY_DETAIL_FIELDS = { subcategory: 150, otherDetails: 500, natureOfGrievance: 150, incidentDate: 40 };
const INCIDENT_LOCATION_FIELDS = {
    district: 100, cityOrTaluka: 100, villageOrWard: 150, locality: 150,
    landmark: 250, locationType: 100, additionalDetails: 500,
};
const SUBMISSION_DETAIL_FIELDS = { expectedResolution: 1000, additionalRemarks: 1000, evidenceDescription: 1000 };
const IDempotencyKeyPattern = /^[A-Za-z0-9._:-]{16,200}$/;
const NATURES = ["Delay in Government Service", "Non-Availability of Government Service", "Poor Quality of Service", "Negligence", "Corruption / Misconduct", "Infrastructure Problem", "Billing / Payment Issue", "Public Safety Concern", "Violation of Government Rules", "Other"];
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
    "Other Government Services": ["Delayed Government Services", "Application Status Issues", "Certificate and Document Issues", "Online Government Portal Problems", "Departmental Service Complaints"],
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

    if (values.incidentLocation) {
        const { district, cityOrTaluka } = values.incidentLocation;
        const districts = LOCATIONS.Gujarat;
        if (district && !districts[district]) return { error: "Incident district is not valid." };
        if (cityOrTaluka && (!district || !districts[district]?.includes(cityOrTaluka))) {
            return { error: "Incident city or taluka is not valid for the district." };
        }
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

    if (body.declarations !== undefined) {
        if (!isPlainObject(body.declarations) || body.declarations.truth !== true || body.declarations.review !== true) {
            return { error: "Both declarations must be accepted before submission." };
        }
        values.declarations = { truth: true, review: true };
    }

    if (body.idempotencyKey !== undefined) {
        if (typeof body.idempotencyKey !== "string" || !IDempotencyKeyPattern.test(body.idempotencyKey)) {
            return { error: "Submission key is invalid." };
        }
        values.idempotencyKey = body.idempotencyKey;
    }

    if (body.location !== undefined && body.location !== null) {
        if (!isPlainObject(body.location)) return { error: "Location must be an object." };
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
        if (location.state !== undefined && location.state !== "Gujarat") return { error: "Location state is not supported." };
        if (location.postalCode !== undefined && !/^[1-9]\d{5}$/.test(location.postalCode)) return { error: "Location postal code must be a valid 6-digit PIN." };
        if (location.postalCode && location.district && PIN_PREFIXES[location.district] && !PIN_PREFIXES[location.district].some((prefix) => location.postalCode.startsWith(prefix))) {
            return { error: "Location postal code does not match the selected district." };
        }
        if (location.city !== undefined && location.state === "Gujarat") {
            const districts = LOCATIONS.Gujarat;
            if (!location.district || !districts[location.district]) return { error: "Location district is not valid." };
            if (!districts[location.district].includes(location.city)) return { error: "Location city or taluka is not valid for the district." };
        }
        // Only the four fields above are kept; anything else in the location is dropped.
        if (Object.keys(location).length) values.location = location;
    }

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

module.exports = { validateGrievanceInput, LIMITS, LOCATION_FIELDS };
