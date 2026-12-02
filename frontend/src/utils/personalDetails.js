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

const normalizeEmail = (value) => String(value ?? "").trim().toLowerCase();
const normalizeText = (value) => String(value ?? "").trim().replace(/\s+/g, " ");

// Compares what the citizen typed with what is on record.
//   saved: { name, email, address }  (address = the last confirmed address text)
//   typed: { name, email, address }
// Returns the details that changed, e.g. [{ field: "name", label: "Full name", from: "A", to: "B" }].
export function detectChanges(saved, typed) {
  const changes = [];
  if (normalizeText(saved.name) !== normalizeText(typed.name)) {
    changes.push({ field: "name", label: "Full name", from: saved.name, to: normalizeText(typed.name) });
  }
  if (normalizeEmail(saved.email) !== normalizeEmail(typed.email)) {
    changes.push({ field: "email", label: "Email address", from: saved.email, to: normalizeEmail(typed.email) });
  }
  if (normalizeText(saved.address) !== normalizeText(typed.address)) {
    changes.push({ field: "address", label: "Residential address", from: saved.address, to: String(typed.address ?? "").trim() });
  }
  return changes;
}
