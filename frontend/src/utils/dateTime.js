// ONE place for dates in the portal. The server works in India time (IST, Asia/Kolkata), so the browser must not
// use its own time zone for "today", date limits or what it shows: a visitor abroad would otherwise see a different
// day than the server accepts.
export const PORTAL_TIME_ZONE = "Asia/Kolkata";

const dayParts = (now) =>
  Object.fromEntries(
    new Intl.DateTimeFormat("en-CA", { timeZone: PORTAL_TIME_ZONE, year: "numeric", month: "2-digit", day: "2-digit" })
      .formatToParts(now)
      .filter(({ type }) => ["year", "month", "day"].includes(type))
      .map(({ type, value }) => [type, value])
  );

// Today's calendar day in India as "YYYY-MM-DD" (what <input type="date"> uses).
export const todayIST = (now = new Date()) => {
  const parts = dayParts(now);
  return `${parts.year}-${parts.month}-${parts.day}`;
};

// The same day `years` years ago (29 Feb falls back to 28 Feb), matching backend/utils/grievance-input.js.
export function yearsAgoIST(years, now = new Date()) {
  const parts = dayParts(now);
  const year = Number(parts.year) - years;
  const month = Number(parts.month);
  const day = Math.min(Number(parts.day), new Date(Date.UTC(year, month, 0)).getUTCDate());
  return `${String(year).padStart(4, "0")}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

const valid = (value) => {
  if (!value) return null;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
};

// "08 Dec 2026"
export function formatDate(value) {
  const date = valid(value);
  return date ? date.toLocaleDateString("en-GB", { timeZone: PORTAL_TIME_ZONE, day: "2-digit", month: "short", year: "numeric" }) : "—";
}

// "08 Dec 2026, 3:30 pm"
export function formatDateTime(value) {
  const date = valid(value);
  if (!date) return "—";
  const day = formatDate(date);
  const time = date.toLocaleTimeString("en-US", { timeZone: PORTAL_TIME_ZONE, hour: "numeric", minute: "2-digit", hour12: true }).toLowerCase();
  return `${day}, ${time}`;
}
