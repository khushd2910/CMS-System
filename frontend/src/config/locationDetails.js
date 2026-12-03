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

export const PIN_PREFIXES = {
  Ahmedabad: ["380", "382", "383"], Amreli: ["364", "365"], Anand: ["388"], Aravalli: ["383"], Banaskantha: ["385"],
  Bharuch: ["392", "393"], Bhavnagar: ["364"], Botad: ["364"], "Chhota Udepur": ["391"], Dahod: ["389"], Dang: ["394"],
  "Devbhumi Dwarka": ["361"], Gandhinagar: ["382"], "Gir Somnath": ["362"], Jamnagar: ["361"], Junagadh: ["362"], Kachchh: ["370"],
  Kheda: ["387"], Mahisagar: ["389"], Mehsana: ["384"], Morbi: ["363"], Narmada: ["393"], Navsari: ["396"], Panchmahal: ["389"],
  Patan: ["384"], Porbandar: ["360"], Rajkot: ["360"], Sabarkantha: ["383"], Surat: ["394", "395"], Surendranagar: ["363"],
  Tapi: ["394"], Vadodara: ["390", "391"], Valsad: ["396"], "Vav-Tharad": ["385"],
};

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
