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
  const { isValidDateInput } = await vite.ssrLoadModule("/src/utils/categoryDepartment.js");
  const { matchPostalOffice, uniquePostalOffices } = await vite.ssrLoadModule("/src/utils/postalLookup.js");
  const { postalDirectoryService } = await vite.ssrLoadModule("/src/services/postalDirectoryService.js");
  const { LOCATIONS } = await vite.ssrLoadModule("/src/data/locations.js");
  const { formatLocationSummary, validateLocationDetails } = await vite.ssrLoadModule("/src/utils/locationDetails.js");

  assert.equal(canAttachFiles("submitted"), true);
  assert.equal(canAttachFiles("in_progress"), true);
  assert.equal(canAttachFiles("resolved"), false);
  assert.equal(canAttachFiles("closed"), false);
  assert.equal(canAttachFiles("rejected"), false);
  assert.equal(isValidDateInput("2026-02-30"), false);
  assert.equal(isValidDateInput("2026-02-28"), true);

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
      description: "This is a sufficiently detailed description of the reported issue for the department to review.",
    },
    locationDetails: {
      state: "Gujarat",
      district: "Ahmedabad",
      cityOrTaluka: "Bavla",
      address: "10 Main Road, near the community hall",
      pinCode: "382220",
    },
    descriptionMedia: {},
  }, []);

  assert.deepEqual(problems, []);
  assert.equal(payload.categoryDetails.incidentDate, incidentDate, "submission keeps the date in ISO form for server validation");
  assert.equal(payload.location.city, "Bavla");
  assert.equal(payload.incidentLocation.district, "Ahmedabad");
  assert.deepEqual(matchPostalOffice({
    name: "Bavla", district: "Ahmedabad", state: "Gujarat", country: "India", block: "Bavla", pinCode: "382220",
  }, LOCATIONS.Gujarat), { district: "Ahmedabad", cityOrTaluka: "Bavla" });
  assert.deepEqual(matchPostalOffice({
    name: "Bavla", district: "Chittorgarh", state: "Rajasthan", country: "India", block: "Bavla", pinCode: "312901",
  }, LOCATIONS.Gujarat), null);
  assert.equal(uniquePostalOffices([
    { name: "Bavla", district: "Ahmedabad", pinCode: "382220" },
    { name: "Bavla", district: "Ahmedabad", pinCode: "382220" },
  ]).length, 1);
  assert.deepEqual(validateLocationDetails({
    district: "Ahmedabad", cityOrTaluka: "Bavla", address: "10 Main Road", pinCode: "382220",
  }, LOCATIONS.Gujarat), {}, "the lookup's actual Bavla PIN is accepted");
  assert.equal(formatLocationSummary({
    address: "12 Test Road, Sanand", locality: "Sanand", cityOrTaluka: "Sanand",
    district: "Ahmedabad", pinCode: "382110",
  }, "Gujarat"), "12 Test Road, Sanand, Ahmedabad, Gujarat - 382110", "location summaries do not repeat a locality already in the address");

  const originalFetch = globalThis.fetch;
  let requestedUrl = "";
  try {
    globalThis.fetch = async (url) => {
      requestedUrl = url;
      return {
        ok: true,
        json: async () => [{
          Status: "Success",
          PostOffice: [
            { Name: "Bavla", District: "Ahmedabad", State: "Gujarat", Country: "India", Pincode: "382220" },
            { Name: "", District: "Ahmedabad", State: "Gujarat", Country: "India", Pincode: "382220" },
          ],
        }],
      };
    };
    assert.deepEqual(await postalDirectoryService.byPinCode("382220"), [{
      name: "Bavla", district: "Ahmedabad", state: "Gujarat", country: "India", block: "", pinCode: "382220",
    }]);
    assert.ok(requestedUrl.endsWith("/pincode/382220"));
    await postalDirectoryService.byPostOffice("Bavla City");
    assert.ok(requestedUrl.endsWith("/postoffice/Bavla%20City"));

    globalThis.fetch = async () => ({
      ok: true,
      json: async () => [{ Status: "Error", PostOffice: null }],
    });
    assert.deepEqual(await postalDirectoryService.byPinCode("999999"), []);
    globalThis.fetch = async () => ({ ok: false, status: 503 });
    await assert.rejects(postalDirectoryService.byPinCode("382220"), /HTTP 503/);
  } finally {
    globalThis.fetch = originalFetch;
  }
  console.log("citizen flow helper: 21 checks passed");
} finally {
  await vite.close();
}
