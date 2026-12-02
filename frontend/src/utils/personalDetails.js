// Helpers for Step 1 of the new-grievance form. The profile address is stored as separate fields
// (see backend/models/user.model.js); the form shows it as one block of text.
export function formatProfileAddress(address) {
  if (!address) return "";
  const { line, landmark, villageOrWard, cityOrTaluka, district, state, pinCode } = address;
  const seen = new Set();
  const parts = [line, landmark, villageOrWard, cityOrTaluka, district, state]
    .map((part) => (part || "").trim())
    .filter((part) => {
      // City and district are often the same word (e.g. Gandhinagar): show it once.
      const key = part.toLowerCase();
      if (!part || seen.has(key)) return false;
      seen.add(key);
      return true;
    });
  const text = parts.join(", ");
  return pinCode ? `${text}${text ? " - " : ""}${pinCode}` : text;
}
