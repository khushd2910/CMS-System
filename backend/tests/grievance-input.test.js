// Plain-Node checks for the grievance input rules (no database needed): npm run test:unit
const assert = require("assert");
const { validateGrievanceInput, incidentDateLimits } = require("../utils/grievance-input");
const { CATEGORIES } = require("../utils/grievance-rules");

const departmentId = "507f1f77bcf86cd799439011";
const good = {
    title: "Broken streetlight",
    description: "The streetlight on my road has not worked for a week",
    category: "Electricity",
    declarations: { truth: true, review: true },
    incidentLocation: { district: "Ahmedabad", cityOrTaluka: "Bavla" },
    location: { address: "10 Main Road", city: "Bavla", state: "Gujarat" },
    requestedDepartmentId: departmentId,
};
const run = (change, options) => validateGrievanceInput({ ...good, ...change }, options);
const errorOf = (change, options) => run(change, options).error;

// A valid request passes and comes back cleaned
assert.deepStrictEqual(run({}).values, good);
assert.deepStrictEqual(run({ title: "  Broken streetlight  " }).values.title, "Broken streetlight", "text is trimmed");
CATEGORIES.forEach((category) => {
    const change = category === "Other"
        ? { category, categoryDetails: { subcategory: "Unlisted Issue", otherDetails: "Valid explanation" } }
        : { category };
    assert(!errorOf(change), `${category} is allowed`);
});

// Not an object at all
for (const body of [undefined, null, "text", 42, [], [good]]) {
    assert(validateGrievanceInput(body).error, `rejects ${JSON.stringify(body)}`);
}

// Citizen address confirmed in Step 1 and the number of files chosen (both optional)
assert.strictEqual(run({ citizenAddress: "  12  Park Lane,\n Bavla " }).values.citizenAddress, "12 Park Lane, Bavla", "address is trimmed and collapsed");
assert(!("citizenAddress" in run({}).values), "no address sent: nothing stored");
assert(!("citizenAddress" in run({ citizenAddress: "   " }).values), "blank address is ignored");
assert(errorOf({ citizenAddress: "x".repeat(501) }), "address over 500 characters is rejected");
assert(!errorOf({ citizenAddress: "x".repeat(500) }), "500 characters is allowed");
assert(errorOf({ citizenAddress: { $gt: "" } }), "an object is not an address");
assert.strictEqual(run({ attachmentCount: 3 }).values.expectedAttachmentCount, 3);
assert.strictEqual(run({ attachmentCount: 0 }).values.expectedAttachmentCount, 0);
for (const bad of [-1, 6, 1.5, "2", {}]) assert(errorOf({ attachmentCount: bad }), `attachmentCount ${JSON.stringify(bad)} is rejected`);

// Title
assert(errorOf({ title: undefined }), "title required");
assert(errorOf({ title: "Hi" }), "title too short");
assert(errorOf({ title: "    a    " }), "spaces do not count");
assert(!errorOf({ title: "x".repeat(120) }), "120 is allowed");
assert(errorOf({ title: "x".repeat(121) }), "121 is too long");
assert(errorOf({ title: { $gt: "" } }), "an object is not text");
assert(errorOf({ title: ["Broken streetlight"] }), "an array is not text");

// Description
assert(errorOf({ description: "too short" }), "description too short");
assert(!errorOf({ description: "d".repeat(2000) }), "2000 is allowed");
assert(errorOf({ description: "d".repeat(2001) }), "2001 is too long");
assert(errorOf({ description: 12345678901234567890123 }), "a number is not text");

// Category
assert(errorOf({ category: "Made up" }), "unknown category");
assert(errorOf({ category: "" }), "empty category");
assert(errorOf({ category: ["Other"] }), "array category");
assert(errorOf({ category: "other" }), "category is case-sensitive, like the form's list");

// Required declaration and conditional details are enforced by the API, not only the browser.
assert(errorOf({ declarations: undefined }), "both submission declarations are required");
assert(errorOf({ declarations: { truth: true, review: false } }), "both declarations must be accepted");
assert(errorOf({
    category: "Other",
    categoryDetails: { subcategory: "Unlisted Issue", otherDetails: "no" },
}), "Other needs a minimum explanation");
assert(errorOf({
    category: "Other",
    categoryDetails: { subcategory: "Unlisted Issue", otherDetails: "x".repeat(201) },
}), "Other explanation limit matches the form");
assert(!errorOf({
    category: "Other Government Services",
    categoryDetails: { subcategory: "Other Unclassified Issues", otherDetails: "Valid issue explanation" },
}), "the API accepts the subcategory shown by the citizen form");
assert(errorOf({
    categoryDetails: { incidentDate: "2026-02-30" },
}), "impossible incident dates are rejected");
assert(errorOf({
    categoryDetails: { incidentDate: "2000-01-01" },
}), "incident dates older than five years are rejected");
assert(errorOf({
    categoryDetails: { incidentDate: new Date(Date.now() + 48 * 60 * 60 * 1000).toISOString().slice(0, 10) },
}), "future incident dates are rejected");
assert.deepStrictEqual(
    incidentDateLimits(new Date("2024-02-29T12:00:00.000Z")),
    { today: "2024-02-29", oldest: "2019-02-28" },
    "five-year boundary handles leap day"
);
const previousDay = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
const [previousYear, previousMonth, previousDate] = previousDay.split("-");
const monthNames = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
assert.strictEqual(
    run({ categoryDetails: { incidentDate: `${previousDate} ${monthNames[Number(previousMonth) - 1]} ${previousYear}` } }).values.categoryDetails.incidentDate,
    previousDay,
    "legacy display-form dates are normalized to ISO"
);
assert(errorOf({
    submissionDetails: { evidenceDescription: "x".repeat(301) },
}), "evidence description limit matches the citizen form");
assert(errorOf({
    incidentLocation: { district: "Ahmedabad", cityOrTaluka: "Bavla", locationType: "Airport" },
}), "location type must be one offered by the citizen form");

// Incident location: required place fields are checked, and only supported location fields are kept.
assert(errorOf({ incidentLocation: undefined }), "incident district and city are required");
assert(errorOf({ location: undefined }), "incident address is required");
assert(errorOf({ location: { address: "  ", city: "Bavla", state: "Gujarat" } }), "empty incident address is rejected");
assert.deepStrictEqual(
    run({ location: { address: " Mahatma Gandhi Road ", city: "Bavla", state: "Gujarat", latitude: 1, evil: "x" } }).values.location,
    { address: "Mahatma Gandhi Road", city: "Bavla", state: "Gujarat" },
    "unknown location fields are dropped"
);
assert(errorOf({ location: "Ahmedabad" }), "location must be an object");
assert(errorOf({ location: ["Ahmedabad"] }), "location may not be an array");
assert(errorOf({ location: { city: 5 } }), "location fields must be text");
assert(errorOf({ location: { city: "x".repeat(101) } }), "city too long");
assert(errorOf({ location: { postalCode: "1".repeat(13) } }), "postal code too long");
assert(!errorOf({ location: { address: "a".repeat(250), city: "Bavla", state: "Gujarat", postalCode: "382220" } }), "limits are inclusive");
assert(!errorOf({
    incidentLocation: { district: "Ahmedabad", cityOrTaluka: "Bavla" },
    location: { address: "10 Main Road", state: "Gujarat", city: "Bavla", postalCode: "382220" },
}), "wizard location validates using the district stored in incidentLocation");
assert(!errorOf({
    incidentLocation: { district: "Ahmedabad", cityOrTaluka: "Bavla" },
    location: { address: "10 Main Road", state: "Gujarat", city: "Bavla", postalCode: "382220" },
}), "a PIN code is format-checked instead of rejected by coarse district prefixes");

// Requested department is required, matching DEPARTMENT_REQUIRED on the citizen form.
const id = departmentId;
assert.strictEqual(run({ requestedDepartmentId: id }).values.requestedDepartmentId, id);
assert.strictEqual(errorOf({ requestedDepartmentId: "" }), "Select the concerned department.", "empty department is rejected");
assert.strictEqual(errorOf({ requestedDepartmentId: undefined }), "Select the concerned department.", "missing department is rejected");
assert(errorOf({ requestedDepartmentId: "not-an-id" }), "bad id format");
assert(errorOf({ requestedDepartmentId: { $ne: null } }), "object id");

// Priority: only staff can set it, and only to a real value
assert.strictEqual(run({ priority: "urgent" }).values.priority, undefined, "citizen priority is ignored");
assert.strictEqual(run({ priority: "nonsense" }).error, undefined, "ignored even when invalid, as before");
assert.strictEqual(run({ priority: "urgent" }, { canSetPriority: true }).values.priority, "urgent");
assert(errorOf({ priority: "critical" }, { canSetPriority: true }), "unknown priority");

// Other fields a caller might sneak in are never returned
const sneaky = validateGrievanceInput({ ...good, status: "resolved", citizenId: "x", departmentId: id, referenceNumber: "GRV-1" }).values;
assert.deepStrictEqual(Object.keys(sneaky).sort(), ["category", "declarations", "description", "incidentLocation", "location", "requestedDepartmentId", "title"]);

console.log("grievance input checks passed");
