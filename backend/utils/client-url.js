// CLIENT_URL may hold several comma-separated origins (CORS accepts all of them).
// Links sent by email must use exactly ONE origin: the first one listed.
const DEFAULT_CLIENT_URL = "http://localhost:5173";

const parseClientOrigins = (value = process.env.CLIENT_URL) =>
    String(value || DEFAULT_CLIENT_URL)
        .split(",")
        .map((origin) => origin.trim().replace(/\/+$/, ""))
        .filter(Boolean);

const getClientUrl = () => parseClientOrigins()[0] || DEFAULT_CLIENT_URL;

module.exports = { parseClientOrigins, getClientUrl };
