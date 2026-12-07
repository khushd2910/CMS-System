export const normalizePostalText = (value) => String(value || "").normalize("NFKD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]/g, "");

const CITY_ALIASES = {
  ahmadabad: "Ahmedabad City",
  ahmadabadcity: "Ahmedabad City",
};

export function matchPostalOffice(office, locations) {
  if (!office || office.country !== "India" || office.state !== "Gujarat") return null;

  const district = Object.keys(locations).find((name) => normalizePostalText(name) === normalizePostalText(office.district));
  if (!district) return null;

  const districtCities = locations[district] || [];
  const blockName = CITY_ALIASES[normalizePostalText(office.block)] || office.block;
  const officeName = CITY_ALIASES[normalizePostalText(office.name)] || office.name;
  const cityOrTaluka = districtCities.find((name) =>
    normalizePostalText(name) === normalizePostalText(blockName) || normalizePostalText(name) === normalizePostalText(officeName)
  ) || "";

  return { district, cityOrTaluka };
}

export function postalOfficeMatchesDistrict(office, district) {
  return office?.country === "India" &&
    office?.state === "Gujarat" &&
    normalizePostalText(office.district) === normalizePostalText(district);
}

export function uniquePostalOffices(offices) {
  const seen = new Set();
  return offices.filter((office) => {
    const key = `${normalizePostalText(office.name)}:${office.pinCode}:${normalizePostalText(office.district)}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}
