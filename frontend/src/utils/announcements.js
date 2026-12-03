// Small, framework-free helpers for the admin Notifications & Announcements screen (testable without a browser).
// The server repeats every one of these checks; they only give the administrator quick feedback.

export const TITLE_MIN = 3;
export const TITLE_MAX = 150;
export const DESCRIPTION_MIN = 10;
export const DESCRIPTION_MAX = 3000;

export const EMPTY_FORM = {
  title: "",
  description: "",
  publishDate: "",
  expiryDate: "",
  audience: "all_citizens",
  departmentId: "",
};

export const STATE_LABELS = { draft: "Draft", scheduled: "Scheduled", active: "Active", expired: "Expired" };
export const stateLabel = (state) => STATE_LABELS[state] || (state ? String(state) : "—");

const DATE_ONLY = /^(\d{4})-(\d{2})-(\d{2})$/;

export function isRealDay(text) {
  const match = DATE_ONLY.exec(typeof text === "string" ? text : "");
  if (!match) return false;
  const [year, month, day] = [Number(match[1]), Number(match[2]), Number(match[3])];
  const check = new Date(Date.UTC(year, month - 1, day));
  return check.getUTCFullYear() === year && check.getUTCMonth() === month - 1 && check.getUTCDate() === day;
}

// Today's calendar day in India ("YYYY-MM-DD"), the same day the server uses.
export const todayInIndia = (now = new Date()) =>
  new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata", year: "numeric", month: "2-digit", day: "2-digit" }).format(now);

// "2025-11-15" -> "15-11-2025" (the format used in the wireframe). Anything else is shown as a dash.
export function formatDay(value) {
  return isRealDay(value) ? value.split("-").reverse().join("-") : "—";
}

export const formatWhen = (value) => (value ? new Date(value).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" }) : "—");

// checkStart / checkEnd: whether the publication / expiry date must not be in the past. True when the announcement
// is being published, or when a published announcement's date is being changed. A draft may keep older dates.
// Returns { field: message } - empty when the form can be sent.
export function validateForm(form, { checkStart = false, checkEnd = false, today = todayInIndia() } = {}) {
  const errors = {};
  const title = (form.title || "").trim();
  const description = (form.description || "").trim();
  if (!title) errors.title = "Announcement title is required.";
  else if (title.length < TITLE_MIN) errors.title = `Title must be at least ${TITLE_MIN} characters.`;
  else if (title.length > TITLE_MAX) errors.title = `Title must be ${TITLE_MAX} characters or fewer.`;

  if (!description) errors.description = "Description is required.";
  else if (description.length < DESCRIPTION_MIN) errors.description = `Description must be at least ${DESCRIPTION_MIN} characters.`;
  else if (description.length > DESCRIPTION_MAX) errors.description = `Description must be ${DESCRIPTION_MAX} characters or fewer.`;

  if (!form.publishDate) errors.publishDate = "Publication date is required.";
  else if (!isRealDay(form.publishDate)) errors.publishDate = "Enter a valid publication date.";
  if (!form.expiryDate) errors.expiryDate = "Expiry date is required.";
  else if (!isRealDay(form.expiryDate)) errors.expiryDate = "Enter a valid expiry date.";

  if (!errors.publishDate && !errors.expiryDate && form.expiryDate <= form.publishDate) {
    errors.expiryDate = "Expiry date must be later than the publication date.";
  }
  if (checkStart && !errors.publishDate && form.publishDate < today) {
    errors.publishDate = "Publication date cannot be in the past. Choose today or a later date.";
  }
  if (checkEnd && !errors.expiryDate && form.expiryDate < today) errors.expiryDate = "Expiry date cannot be in the past.";

  if (form.audience !== "all_citizens" && form.audience !== "department") errors.audience = "Choose a target audience.";
  if (form.audience === "department" && !form.departmentId) errors.departmentId = "Select a department.";
  return errors;
}

// The body sent to the API. The department is only sent for a department audience.
export function toPayload(form) {
  const payload = {
    title: form.title.trim(),
    description: form.description.trim(),
    publishDate: form.publishDate,
    expiryDate: form.expiryDate,
    audience: form.audience,
  };
  if (form.audience === "department") payload.departmentId = form.departmentId;
  return payload;
}

// An announcement from the API -> the values of the form.
export function toForm(announcement) {
  return {
    title: announcement.title || "",
    description: announcement.description || "",
    publishDate: announcement.publishDate || "",
    expiryDate: announcement.expiryDate || "",
    audience: announcement.audience || "all_citizens",
    departmentId: announcement.departmentId || "",
  };
}
