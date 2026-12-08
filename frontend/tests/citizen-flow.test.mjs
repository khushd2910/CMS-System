import assert from "node:assert/strict";
import { createServer } from "vite";
import { fileURLToPath } from "node:url";

const vite = await createServer({
  root: fileURLToPath(new URL("..", import.meta.url)),
  server: { middlewareMode: true },
  appType: "custom",
  logLevel: "error",
});

try {
  const { canAttachFiles } = await vite.ssrLoadModule("/src/utils/grievanceRules.js");
  const { buildSubmission } = await vite.ssrLoadModule("/src/utils/submitGrievance.js");
  const { isValidDateInput, incidentDateLimits } = await vite.ssrLoadModule("/src/utils/categoryDepartment.js");
  const { LOCATIONS } = await vite.ssrLoadModule("/src/data/locations.js");
  const { formatLocationSummary, validateLocationDetails } = await vite.ssrLoadModule("/src/utils/locationDetails.js");
  const { validateNewPassword, validateDob } = await vite.ssrLoadModule("/src/utils/validators.js");

  assert.equal(canAttachFiles("submitted"), true);
  assert.equal(canAttachFiles("in_progress"), true);
  assert.equal(canAttachFiles("resolved"), false);
  assert.equal(canAttachFiles("closed"), false);
  assert.equal(canAttachFiles("rejected"), false);
  assert.equal(isValidDateInput("2026-02-30"), false);
  assert.equal(isValidDateInput("2026-02-28"), true);
  assert.match(validateNewPassword("Aa1!" + "x".repeat(69)), /too long/i);
  assert.match(validateNewPassword("p@ssw0rd"), /less common/i);

  const incidentDate = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
  const { payload, problems } = buildSubmission({
    submissionKey: "submission-key-1234567890",
    personalDetails: { fullName: "Citizen Name", email: "citizen@example.test", address: "10 Main Road" },
    categoryDepartment: {
      title: "Unlisted government service",
      category: "Other Government Services",
      subcategory: "Other Unclassified Issues",
      departmentId: "507f1f77bcf86cd799439011",
      departmentName: "Public Services",
      otherDetails: "This issue is not listed elsewhere.",
      incidentDate,
    },
    locationDetails: {
      state: "Gujarat",
      district: "Ahmedabad",
      cityOrTaluka: "Bavla",
      address: "10 Main Road, near the community hall",
      pinCode: "382220",
    },
    descriptionMedia: { description: "This is a sufficiently detailed description of the reported issue for the department to review." },
  }, []);

  assert.deepEqual(problems, []);
  assert.equal(payload.categoryDetails.incidentDate, incidentDate, "submission keeps the date in ISO form for server validation");
  assert.equal(payload.location.city, "Bavla");
  assert.equal(payload.incidentLocation.district, "Ahmedabad");
  assert.equal(payload.citizenAddress, "10 Main Road", "the address confirmed in Step 1 is sent with the grievance");
  assert.equal(payload.attachmentCount, 0, "no files chosen");
  const lost = buildSubmission({
    personalDetails: { fullName: "Citizen Name", email: "citizen@example.test", address: "" },
    descriptionMedia: { attachmentCount: 3 },
  }, []);
  assert.equal(lost.payload.attachmentCount, 3, "the number chosen in Step 4 is kept even if the files were lost on reload");
  assert.ok(!("citizenAddress" in lost.payload), "a blank address is not sent");
  assert.deepEqual(validateLocationDetails({
    district: "Ahmedabad", cityOrTaluka: "Bavla", address: "10 Main Road", pinCode: "382220",
  }, LOCATIONS.Gujarat), {}, "citizens can submit a manually entered PIN");
  assert.equal(formatLocationSummary({
    address: "12 Test Road, Sanand", locality: "Sanand", cityOrTaluka: "Sanand",
    district: "Ahmedabad", pinCode: "382110",
  }, "Gujarat"), "12 Test Road, Sanand, Ahmedabad, Gujarat - 382110", "location summaries do not repeat a locality already in the address");
  console.log("citizen flow helper: 12 checks passed");
  // Review step: every problem must point at the step that actually has the field.
  const stepsFor = (draft, files = []) => buildSubmission(draft, files).problems.map((problem) => problem.step);
  const baseDraft = (overrides = {}) => ({
    submissionKey: "submission-key-1234567890",
    personalDetails: { fullName: "Citizen Name", email: "citizen@example.test", address: "10 Main Road" },
    categoryDepartment: {
      title: "Unlisted government service", category: "Other Government Services", subcategory: "Other Unclassified Issues",
      departmentId: "507f1f77bcf86cd799439011", otherDetails: "This issue is not listed elsewhere.",
      ...overrides.categoryDepartment,
    },
    locationDetails: { state: "Gujarat", district: "Ahmedabad", cityOrTaluka: "Bavla", address: "10 Main Road, near the community hall", pinCode: "382220" },
    descriptionMedia: { description: "This is a sufficiently detailed description of the reported issue for the department to review.", ...overrides.descriptionMedia },
  });
  assert.deepEqual(stepsFor(baseDraft({ categoryDepartment: { title: "" } })), [2], "a missing title is fixed in Step 2");
  assert.deepEqual(stepsFor(baseDraft({ descriptionMedia: { description: "short" } })), [4], "a short description is fixed in Step 4");
  assert.deepEqual(stepsFor(baseDraft({ descriptionMedia: { description: "x".repeat(2001) } })), [4, 4], "an over-long description is fixed in Step 4");
  assert.deepEqual(stepsFor(baseDraft({ descriptionMedia: { additionalRemarks: "x".repeat(5000) } })), [4], "over-long remarks are fixed in Step 4");
  console.log("citizen flow review-step routing: 4 checks passed");

  // Dates follow India time (the server's day), not the browser's time zone.
  const { todayIST, yearsAgoIST, formatDate, formatDateTime } = await vite.ssrLoadModule("/src/utils/dateTime.js");
  const lateUtc = new Date("2026-12-07T20:00:00Z"); // already 8 Dec, 01:30 in India
  assert.equal(todayIST(lateUtc), "2026-12-08");
  assert.deepEqual(incidentDateLimits(lateUtc), { min: "2021-12-08", max: "2026-12-08" });
  assert.equal(yearsAgoIST(5, new Date("2028-02-29T06:00:00Z")), "2023-02-28", "29 Feb falls back like the server");
  assert.equal(formatDate("2026-12-07T20:00:00Z"), "08 Dec 2026");
  assert.equal(formatDateTime("2026-12-07T20:00:00Z"), "08 Dec 2026, 1:30 am");
  assert.equal(formatDate("nonsense"), "—");
  assert.equal(validateDob("2999-01-01"), "Enter a valid date of birth.");
  assert.equal(validateDob("1990-05-17"), "");
  assert.equal(validateDob(""), "");
  assert.equal(validateDob(yearsAgoIST(18)), "");
  assert.equal(validateDob(yearsAgoIST(17)), "You must be at least 18 years old.");
  console.log("citizen flow IST dates: 11 checks passed");

  // Raw status names must never reach the screen, including in notifications saved before the server was fixed.
  const { humanizeStatusText } = await vite.ssrLoadModule("/src/utils/statusText.js");
  assert.equal(
    humanizeStatusText("Your grievance GRV-1 changed from under_review to in_progress."),
    "Your grievance GRV-1 changed from under review to in progress.",
  );
  assert.equal(humanizeStatusText("changed from submitted to resolved."), "changed from submitted to resolved.");
  assert.equal(humanizeStatusText(undefined), "");

  // The portal serves Gujarat only, so the registration and profile lists must not offer other states.
  assert.deepEqual(Object.keys(LOCATIONS), ["Gujarat"], "only Gujarat is offered");
  assert.ok(LOCATIONS.Gujarat.Ahmedabad.includes("Bavla"));
  console.log("citizen flow status text and locations: 5 checks passed");

} finally {
  await vite.close();
}
