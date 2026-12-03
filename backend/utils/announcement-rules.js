// Rules for public announcements, in one place so the controller, the public feed and the tests agree.
//
// Dates: the administrator picks calendar days ("2026-12-05"). The portal is for India, so a day means
// India time (UTC+05:30, no daylight saving).
//   publishDate is stored as 00:00:00.000 of that day, expiryDate as 23:59:59.999 of that day.
const IST_OFFSET_MS = 330 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;

const AUDIENCES = ["all_citizens", "department"];
const STATUSES = ["draft", "published"];
const STATES = ["draft", "scheduled", "active", "expired"];
const TITLE_MIN = 3;
const TITLE_MAX = 150;
const DESCRIPTION_MIN = 10;
const DESCRIPTION_MAX = 3000;
const MAX_FUTURE_DAYS = 3650;

const DATE_ONLY = /^(\d{4})-(\d{2})-(\d{2})$/;

// "2026-12-05" -> { year, month, day } or null when it is not a real calendar day.
const parseDateOnly = (text) => {
    const match = typeof text === "string" ? DATE_ONLY.exec(text.trim()) : null;
    if (!match) return null;
    const [year, month, day] = [Number(match[1]), Number(match[2]), Number(match[3])];
    const check = new Date(Date.UTC(year, month - 1, day));
    if (check.getUTCFullYear() !== year || check.getUTCMonth() !== month - 1 || check.getUTCDate() !== day) return null;
    return { year, month, day };
};

const startOfDay = ({ year, month, day }) => new Date(Date.UTC(year, month - 1, day) - IST_OFFSET_MS);
const endOfDay = (parts) => new Date(startOfDay(parts).getTime() + DAY_MS - 1);

// A stored moment -> the India calendar day it falls on, "YYYY-MM-DD".
const toDateOnly = (value) => {
    if (!value) return "";
    const date = value instanceof Date ? value : new Date(value);
    if (Number.isNaN(date.getTime())) return "";
    return new Date(date.getTime() + IST_OFFSET_MS).toISOString().slice(0, 10);
};

const todayDateOnly = (now = new Date()) => toDateOnly(now);

// draft / scheduled (published, not yet started) / active / expired.
const stateOf = (announcement, now = new Date()) => {
    if (announcement.status !== "published") return "draft";
    if (now < new Date(announcement.publishDate)) return "scheduled";
    if (now > new Date(announcement.expiryDate)) return "expired";
    return "active";
};

// MongoDB conditions for each state (used by the admin list filter). Deleted ones are excluded by the caller.
const stateFilter = (state, now = new Date()) => {
    switch (state) {
        case "draft": return { status: { $ne: "published" } };
        case "scheduled": return { status: "published", publishDate: { $gt: now } };
        case "active": return { status: "published", publishDate: { $lte: now }, expiryDate: { $gte: now } };
        case "expired": return { status: "published", expiryDate: { $lt: now } };
        default: return {};
    }
};

// What anybody may see right now: published, not deleted, started, not yet expired.
const visibleNowFilter = (now = new Date()) => ({
    isDeleted: { $ne: true },
    ...stateFilter("active", now),
});

// Which audiences a signed-in (or anonymous) person may read. The role and department come from the
// database record loaded by the auth middleware, never from anything the browser sent.
const audienceFilterFor = (user) => {
    if (user && user.role === "admin") return {};
    if (user && user.role === "manager" && user.departmentId) {
        return { $or: [{ audience: "all_citizens" }, { audience: "department", departmentId: user.departmentId }] };
    }
    return { audience: "all_citizens" };
};

const CONTROL_CHARS = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g;
// Plain text only: line breaks are kept, other control characters are dropped.
const cleanText = (value) => value.replace(/\r\n?/g, "\n").replace(CONTROL_CHARS, "").trim();

const audienceLabel = (announcement) => {
    if (announcement.audience === "all_citizens") return "All Citizens";
    return announcement.departmentId?.name || "Specific Department";
};

module.exports = {
    IST_OFFSET_MS, AUDIENCES, STATUSES, STATES,
    TITLE_MIN, TITLE_MAX, DESCRIPTION_MIN, DESCRIPTION_MAX, MAX_FUTURE_DAYS,
    parseDateOnly, startOfDay, endOfDay, toDateOnly, todayDateOnly,
    stateOf, stateFilter, visibleNowFilter, audienceFilterFor, cleanText, audienceLabel,
};
