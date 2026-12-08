const buckets = new Map();
const MAX_BUCKETS = 100000;

const makeRateLimiter = ({ windowMs, max, key }) => (req, res, next) => {
    const now = Date.now();
    const bucketKey = key(req);
    const current = buckets.get(bucketKey);
    if (!current || current.expiresAt <= now) {
        if (buckets.size >= MAX_BUCKETS) {
            res.set("Retry-After", "60");
            return res.status(503).json({ message: "Request protection is temporarily unavailable. Please try again later." });
        }
        buckets.set(bucketKey, { count: 1, expiresAt: now + windowMs });
        return next();
    }
    if (current.count >= max) {
        res.set("Retry-After", String(Math.ceil((current.expiresAt - now) / 1000)));
        return res.status(429).json({ message: "Too many requests. Please try again later." });
    }
    current.count += 1;
    return next();
};

setInterval(() => {
    const now = Date.now();
    for (const [key, bucket] of buckets) if (bucket.expiresAt <= now) buckets.delete(key);
}, 60 * 1000).unref();

const requestKey = (prefix) => (req) => `${prefix}:${req.user?._id || req.ip || req.socket?.remoteAddress || "unknown"}`;

module.exports = {
    grievanceCreateLimiter: makeRateLimiter({ windowMs: 15 * 60 * 1000, max: 20, key: requestKey("grievance-create") }),
    // CSV exports of the audit trail are bulk reads: a few per quarter hour is plenty for a person.
    auditExportLimiter: makeRateLimiter({ windowMs: 15 * 60 * 1000, max: 10, key: requestKey("audit-export") }),
    // Report exports (CSV / PDF) read many grievances at once.
    reportExportLimiter: makeRateLimiter({ windowMs: 15 * 60 * 1000, max: 20, key: requestKey("report-export") }),
    // Public landing-page statistics (no login): cheap counts, but still limited per visitor.
    publicStatsLimiter: makeRateLimiter({ windowMs: 60 * 1000, max: 60, key: requestKey("public-stats") }),
    // Public tracking: needs reference number + e-mail, so guessing is limited hard per visitor.
    publicTrackLimiter: makeRateLimiter({ windowMs: 15 * 60 * 1000, max: 20, key: requestKey("public-track") }),
    contactSubmitLimiter: makeRateLimiter({ windowMs: 15 * 60 * 1000, max: 5, key: requestKey("contact-submit") }),
    attachmentUploadLimiter: makeRateLimiter({ windowMs: 15 * 60 * 1000, max: 30, key: requestKey("attachment-upload") }),
    captchaLimiter: makeRateLimiter({ windowMs: 15 * 60 * 1000, max: 30, key: requestKey("auth-captcha") }),
    registerLimiter: makeRateLimiter({ windowMs: 15 * 60 * 1000, max: 10, key: requestKey("auth-register") }),
    verificationLimiter: makeRateLimiter({ windowMs: 15 * 60 * 1000, max: 20, key: requestKey("auth-verification") }),
    passwordResetLimiter: makeRateLimiter({ windowMs: 15 * 60 * 1000, max: 10, key: requestKey("auth-password-reset") }),
};
