const crypto = require("crypto");
const EmailRequestLimit = require("../models/email-request-limit.model");

const WINDOW_MS = 24 * 60 * 60 * 1000;
const MAX_REQUESTS = 5;
const MAX_REQUESTS_PER_IP = 20;

const requestKey = (email, purpose) =>
    crypto.createHash("sha256").update(`${purpose}:${email.toLowerCase()}`).digest("hex");

const consumeCounter = async (key, maxRequests) => {
    const now = new Date();
    const existing = await EmailRequestLimit.findOneAndUpdate(
        { key, count: { $lt: maxRequests }, windowExpiresAt: { $gt: now } },
        { $inc: { count: 1 } },
        { returnDocument: "after" }
    );
    if (existing) return { allowed: true, retryAfterSeconds: 0 };

    const windowExpiresAt = new Date(now.getTime() + WINDOW_MS);
    try {
        const reset = await EmailRequestLimit.findOneAndUpdate(
            {
                key,
                $or: [
                    { windowExpiresAt: { $lte: now } },
                    { windowExpiresAt: { $exists: false } },
                ],
            },
            { $set: { count: 1, windowExpiresAt, expiresAt: windowExpiresAt } },
            { upsert: true, returnDocument: "after", runValidators: true }
        );
        if (reset) return { allowed: true, retryAfterSeconds: 0 };
    } catch (error) {
        if (error.code !== 11000) throw error;
    }

    const current = await EmailRequestLimit.findOne({ key }).select("windowExpiresAt");
    const retryAfterSeconds = current
        ? Math.max(1, Math.ceil((current.windowExpiresAt.getTime() - Date.now()) / 1000))
        : 1;
    return { allowed: false, retryAfterSeconds };
};

const consumeEmailRequest = async (email, purpose, ip) => {
    const emailLimit = await consumeCounter(requestKey(email, purpose), MAX_REQUESTS);
    if (!emailLimit.allowed || !ip) return emailLimit;
    return consumeCounter(requestKey(ip, "email-send-ip"), MAX_REQUESTS_PER_IP);
};

module.exports = { consumeEmailRequest, MAX_REQUESTS, MAX_REQUESTS_PER_IP, WINDOW_MS };
