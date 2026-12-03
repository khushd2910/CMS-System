// Helpers for Step 3 (Location Details): checking the answers and building a short summary.
import { LOCATION_LIMITS, LOCATION_TYPES, PIN_PREFIXES } from "../config/locationDetails";

const PIN_PATTERN = /^[1-9]\d{5}$/; // Indian PIN codes are six digits and never start with 0

// locations: { District: ["Taluka / City", ...] } for the portal's state.
export function validateLocationDetails(form, locations) {
  const found = {};
  const clean = (value) => String(value ?? "").trim();

  if (!form.district) found.district = "Select the district.";
  else if (!locations[form.district]) found.district = "Select a district from the list.";

  if (!form.cityOrTaluka) found.cityOrTaluka = form.district ? "Select the taluka or city." : "Select a district first.";
  else if (!(locations[form.district] || []).includes(form.cityOrTaluka)) found.cityOrTaluka = "Select a taluka or city from the list.";

  if (clean(form.villageOrWard).length > LOCATION_LIMITS.villageOrWardMax) {
    found.villageOrWard = `Use ${LOCATION_LIMITS.villageOrWardMax} characters or fewer.`;
  }
  if (clean(form.locality).length > LOCATION_LIMITS.localityMax) found.locality = `Use ${LOCATION_LIMITS.localityMax} characters or fewer.`;

  const address = clean(form.address);
  if (!address) found.address = "Enter the complete address where the issue occurred.";
  else if (address.length < LOCATION_LIMITS.addressMin) found.address = `Please enter a fuller address (at least ${LOCATION_LIMITS.addressMin} characters).`;
  else if (address.length > LOCATION_LIMITS.addressMax) found.address = `The address must be ${LOCATION_LIMITS.addressMax} characters or fewer.`;

  const pinCode = clean(form.pinCode);
  if (pinCode && !PIN_PATTERN.test(pinCode)) found.pinCode = "Enter a valid 6-digit PIN code.";
  if (pinCode && PIN_PATTERN.test(pinCode) && PIN_PREFIXES[form.district] && !PIN_PREFIXES[form.district].some((prefix) => pinCode.startsWith(prefix))) {
    found.pinCode = "Enter a PIN code that belongs to the selected district.";
  }

  if (clean(form.landmark).length > LOCATION_LIMITS.landmarkMax) found.landmark = `Use ${LOCATION_LIMITS.landmarkMax} characters or fewer.`;
  if (clean(form.additionalDetails).length > LOCATION_LIMITS.additionalDetailsMax) {
    found.additionalDetails = `Use ${LOCATION_LIMITS.additionalDetailsMax} characters or fewer.`;
  }
  if (form.locationType && !LOCATION_TYPES.includes(form.locationType)) found.locationType = "Select a location type from the list.";
  return found;
}

// One readable line of the location, without repeating a word (a city and its district are often the same).
export function formatLocationSummary(form, state) {
  const seen = new Set();
  const parts = [form.address, form.landmark && `Near ${form.landmark.trim()}`, form.locality, form.villageOrWard, form.cityOrTaluka, form.district, state]
    .map((part) => String(part || "").trim())
    .filter((part) => {
      const key = part.toLowerCase();
      if (!part || seen.has(key)) return false;
      seen.add(key);
      return true;
    });
  const text = parts.join(", ");
  return form.pinCode?.trim() ? `${text} - ${form.pinCode.trim()}` : text;
}
