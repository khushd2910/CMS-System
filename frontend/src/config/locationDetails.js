// Settings for Step 3 (Location Details) of the new-grievance form.
// The district and taluka/city lists themselves live in data/locations.js (the same data the registration form uses).

// The portal's jurisdiction. Districts and talukas are read from LOCATIONS[JURISDICTION_STATE].
// To serve another state, change this one value (the state must exist in data/locations.js).
export const JURISDICTION_STATE = "Gujarat";

export const LOCATION_TYPES = [
  "Residential Area",
  "Public Place",
  "Government Office",
  "Road / Highway",
  "Commercial Area",
  "Rural Area",
  "Other",
];

// Longest text each field may hold. The address, city (taluka/city), state and PIN maximums match the backend
// location fields (backend/utils/grievance-input.js: address 250, city 100, state 100, postalCode 12).
export const LOCATION_LIMITS = {
  addressMin: 10,
  addressMax: 250,
  villageOrWardMax: 100,
  localityMax: 100,
  landmarkMax: 100,
  additionalDetailsMax: 500,
};
