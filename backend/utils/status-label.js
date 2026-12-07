/**
 * Turns a stored status ("under_review", "in_progress") into words a person can read ("under review").
 * Use it for every status that appears in a message, notification or email. Stored values never change.
 */
const statusLabel = (status) => String(status ?? "").replace(/_/g, " ").trim();

module.exports = { statusLabel };
