// Stored statuses look like "under_review" and "in_progress". People should never see the underscore.
// The server now writes readable messages, but notifications saved earlier still contain the raw names,
// so every place that shows a notification message runs it through here.
const RAW_STATUS = /\b(under_review|in_progress)\b/g;

export const humanizeStatusText = (text) => String(text ?? "").replace(RAW_STATUS, (match) => match.replace("_", " "));
