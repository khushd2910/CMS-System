const buckets = new Map();
const MAX_BUCKETS = 100000;
let redis = null;
let redisWarningShown = false;

const getRedis = () => {
    if (!process.env.REDIS_URL) return null;
    if (!redis) {
        const Redis = require("ioredis");
        redis = new Redis(process.env.REDIS_URL, { lazyConnect: true, maxRetriesPerRequest: 1 });
        redis.on("error", () => {
            if (!redisWarningShown) {
                console.error("[security] Redis unavailable; falling back to process-local rate-limit state.");
                redisWarningShown = true;
            }
        });
    }
    return redis;
};

const makeRateLimiter = ({ windowMs, max, key }) => async (req, res, next) => {
    const now = Date.now();
    const bucketKey = key(req);
    const redisClient = getRedis();
    if (redisClient) {
        try {
            if (redisClient.status === "wait") await redisClient.connect();
            const redisKey = `cms:rate:${bucketKey}`;
            const count = await redisClient.incr(redisKey);
            if (count === 1) await redisClient.pexpire(redisKey, windowMs);
            const ttlMs = await redisClient.pttl(redisKey);
            if (count > max) {
                const retryAfter = Math.max(1, Math.ceil(ttlMs / 1000));
                res.set("Retry-After", String(retryAfter));
                return res.status(429).json({
                    message: "Too many requests. Please try again later.",
                    retryAfterSeconds: retryAfter,
                });
            }
            return next();
        } catch (error) {
            if (!redisWarningShown) {
                console.error("[security] Redis unavailable; falling back to process-local rate-limit state.");
                redisWarningShown = true;
            }
        }
    }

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

const readLimit = (name, fallback) => {
    const value = Number.parseInt(process.env[name] ?? "", 10);
    return Number.isFinite(value) && value > 0 ? value : fallback;
};

const requestKey = (prefix) => (req) => `${prefix}:${req.user?._id || req.ip || req.socket?.remoteAddress || "unknown"}`;

module.exports = {
    // Coarse flood guard that runs BEFORE sign-in is checked, so it can only key on the IP address. Shared addresses
    // (college or office networks, mobile-carrier NAT) put many people behind one IP, so the ceiling is generous; the
    // sensitive routes (login, registration, uploads, password and email changes) have their own tighter limits, and
    // signed-in people are limited per account by userApiLimiter below. API_IP_RATE_LIMIT_MAX changes the number.
    globalApiLimiter: makeRateLimiter({ windowMs: 15 * 60 * 1000, max: readLimit("API_IP_RATE_LIMIT_MAX", 1000), key: requestKey("global-api") }),
    // Per signed-in account (called from authenticate once the token is verified), so one person's activity never
    // uses up the allowance of someone else on the same network. API_USER_RATE_LIMIT_MAX changes the number.
    userApiLimiter: makeRateLimiter({ windowMs: 15 * 60 * 1000, max: readLimit("API_USER_RATE_LIMIT_MAX", 600), key: requestKey("user-api") }),
    // Deleting an account asks for the password, so wrong guesses must be limited (per account, counts every attempt).
    accountDeleteLimiter: makeRateLimiter({ windowMs: 15 * 60 * 1000, max: 5, key: requestKey("account-delete") }),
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
    adminOtpVerifyLimiter: makeRateLimiter({ windowMs: 15 * 60 * 1000, max: 10, key: requestKey("admin-otp-verify") }),
    adminOtpResendLimiter: makeRateLimiter({ windowMs: 15 * 60 * 1000, max: 5, key: requestKey("admin-otp-resend") }),
    staffLoginLimiter: makeRateLimiter({ windowMs: 15 * 60 * 1000, max: 20, key: requestKey("staff-login") }),
    passwordResetLimiter: makeRateLimiter({ windowMs: 15 * 60 * 1000, max: 10, key: requestKey("auth-password-reset") }),
};
