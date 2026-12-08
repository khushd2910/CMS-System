const bcrypt = require("../utils/bcrypt");
const jwt = require("jsonwebtoken");
const crypto = require("crypto");
const { User, PendingRegistration, AdminLoginChallenge, AuditLog, Grievance } = require("../models");
const { getSecret } = require("../middleware/auth");
const {
    sendPasswordResetEmail,
    sendVerificationEmail,
    sendAdminLoginOtpEmail,
    sendEmailChangeVerificationEmail,
    sendEmailChangedNoticeEmail,
    isEmailConfigured,
} = require("../utils/email");
const { getClientUrl } = require("../utils/client-url");
const { createCaptcha, verifyHumanChallenge } = require("../utils/captcha");
const {
    getLockStatus,
    getCitizenLockStatus,
    recordCitizenLoginAttempt,
    recordCitizenBlocked,
    clearCitizenPairFailures,
} = require("../utils/login-throttle");
const { recordAudit, normalizeIdentifier, clientIp } = require("../utils/audit");
const { passwordPolicyError } = require("../utils/password");
const { LOCATIONS } = require("../utils/location-rules");
const { consumeEmailRequest } = require("../utils/email-request-limiter");
const ACCESS_TOKEN_TTL = "30m";

const publicUser = (user) => ({
    id: user._id,
    role: user.role,
    name: user.name,
    email: user.email,
    departmentId: user.departmentId,
});

// "sat" = when the person really signed in (seconds). A refreshed token keeps the original value, so a session
// can be extended while the person is active but never beyond MAX_SESSION_SECONDS in total.
const MAX_SESSION_SECONDS = 8 * 60 * 60;
const createToken = (user, sessionStartedAt) =>
    jwt.sign({
        userId: user._id.toString(),
        role: user.role,
        tv: user.tokenVersion || 0,
        sat: sessionStartedAt || Math.floor(Date.now() / 1000),
    }, getSecret(), {
        expiresIn: ACCESS_TOKEN_TTL,
    });

// A real bcrypt hash compared against when the account does not exist, so a missing account
// takes as long to reject as a wrong password (no account-enumeration through timing).
const DUMMY_HASH = bcrypt.hashSync("not-a-real-password", 12);

const smtpConfigured = isEmailConfigured;
const requireValidCaptcha = async (req, res, onFailure) => {
    const result = await verifyHumanChallenge({
        id: req.body?.captchaId,
        answer: req.body?.captchaAnswer,
        ip: clientIp(req),
    });
    if (result.unavailable) {
        res.status(503).json({
            message: "CAPTCHA verification is unavailable. Please try again later.",
            code: "CAPTCHA_UNAVAILABLE",
        });
        return false;
    }
    if (!result.verified) {
        if (onFailure) await onFailure();
        res.status(400).json({ message: "CAPTCHA verification failed.", code: "CAPTCHA_INVALID" });
        return false;
    }
    return true;
};
const EMAIL_PATTERN = /^[^\s@]+@[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?(?:\.[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?)*\.[A-Za-z]{2,}$/;

// The citizen sign-in accepts email addresses only.
const identifierQuery = (identifier) => {
    return EMAIL_PATTERN.test(identifier)
        ? { email: identifier.toLowerCase() }
        : null;
};

const EMAIL_CODE_TTL_MS = 10 * 60 * 1000;
const EMAIL_CODE_MAX_ATTEMPTS = 5;
const EMAIL_CODE_ATTEMPT_WINDOW_MS = 24 * 60 * 60 * 1000;
const PENDING_REGISTRATION_TTL_MS = 24 * 60 * 60 * 1000;
const GENERIC_EMAIL_RESPONSE_MIN_MS = 250;

const waitForGenericEmailResponse = async (startedAt) => {
    const remaining = GENERIC_EMAIL_RESPONSE_MIN_MS - (Date.now() - startedAt);
    if (remaining > 0) await new Promise((resolve) => setTimeout(resolve, remaining));
};

const newVerificationCode = () => {
    const code = crypto.randomInt(0, 1000000).toString().padStart(6, "0");
    return {
        code,
        hash: crypto.createHash("sha256").update(code).digest("hex"),
        expires: new Date(Date.now() + EMAIL_CODE_TTL_MS),
    };
};

const deliverVerification = ({ email, name, code }) =>
    sendVerificationEmail({ email, name, code });

const GENDERS = ["male", "female", "other", "prefer_not_to_say"];
const clean = (value) => (typeof value === "string" ? value.trim() : "");
// The portal serves Gujarat only (grievances accept only Gujarat locations), so an address must be in Gujarat
// with a district and taluka from the official list. The browser forms offer the same list.
const gujaratLocationError = (address) => {
    if (address.state !== "Gujarat") return "This portal currently serves addresses in Gujarat only.";
    const cities = LOCATIONS.Gujarat[address.district];
    if (!cities) return "District is not valid for Gujarat.";
    if (!cities.includes(address.cityOrTaluka)) return "City or taluka is not valid for the selected district.";
    return null;
};

const MIN_CITIZEN_AGE_YEARS = 18;

const istDay = (now = new Date()) => {
    const parts = Object.fromEntries(
        new Intl.DateTimeFormat("en-CA", {
            timeZone: "Asia/Kolkata",
            year: "numeric",
            month: "2-digit",
            day: "2-digit",
        })
            .formatToParts(now)
            .filter(({ type }) => ["year", "month", "day"].includes(type))
            .map(({ type, value }) => [type, value])
    );
    return `${parts.year}-${parts.month}-${parts.day}`;
};

// The latest birth date on which someone is already `years` years old, in India time (29 Feb falls back to 28 Feb).
const latestBirthDate = (years, now = new Date()) => {
    const [year, month, day] = istDay(now).split("-").map(Number);
    const birthYear = year - years;
    const birthDay = Math.min(day, new Date(Date.UTC(birthYear, month, 0)).getUTCDate());
    return `${birthYear}-${String(month).padStart(2, "0")}-${String(birthDay).padStart(2, "0")}`;
};

// Date of birth: empty means "not given". Returns { value } (a Date, or null for empty) or { error }.
const parseDateOfBirth = (raw) => {
    if (raw === null || (typeof raw === "string" && !raw.trim())) return { value: null };
    if (typeof raw !== "string") return { error: "Date of birth is not valid." };
    const iso = raw.trim().slice(0, 10);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(iso)) return { error: "Date of birth is not valid." };
    const dob = new Date(`${iso}T00:00:00.000Z`);
    if (Number.isNaN(dob.getTime()) || dob.toISOString().slice(0, 10) !== iso || iso < "1900-01-01" || iso > istDay()) {
        return { error: "Date of birth is not valid." };
    }
    if (iso > latestBirthDate(MIN_CITIZEN_AGE_YEARS)) {
        return { error: `You must be at least ${MIN_CITIZEN_AGE_YEARS} years old.` };
    }
    return { value: dob };
};

// What a citizen may read about their own profile.
const citizenProfile = (user) => ({
    ...publicUser(user),
    address: user.address || {},
    dateOfBirth: user.dateOfBirth ? new Date(user.dateOfBirth).toISOString().slice(0, 10) : "",
    gender: user.gender || "",
});

const authResponse = (user, sessionStartedAt) => ({
    user: publicUser(user),
    token: createToken(user, sessionStartedAt),
    tokenType: "Bearer",
    expiresIn: ACCESS_TOKEN_TTL,
});

// Citizen sign-in audit trail (event "citizen_login"). Failed attempts are already limited by the login lock-out,
// and "blocked" rows are written at most once a minute per IP + account so a locked account cannot flood the log.
const auditCitizenLogin = (req, outcome, reason, identifier, user) =>
    recordAudit(req, { event: "citizen_login", outcome, reason, role: "citizen", identifier, user });
const auditCitizenBlocked = async (req, identifier) => {
    const recent = await AuditLog.exists({
        event: "citizen_login", outcome: "blocked", identifier: normalizeIdentifier(identifier), ip: clientIp(req),
        createdAt: { $gt: new Date(Date.now() - 60 * 1000) },
    });
    if (!recent) await auditCitizenLogin(req, "blocked", "locked", identifier);
};

// At most 5 registration/resend requests per IP + email every 15 minutes.
const RESEND_WINDOW_MS = 15 * 60 * 1000;
const RESEND_MAX = 5;
const resendRequests = new Map();
// Counts one request for this key. Returns 0 when the request is allowed, otherwise the number of
// seconds until the window ends (so the client can tell the person how long to wait).
const resendWaitSeconds = (key) => {
    const now = Date.now();
    const entry = resendRequests.get(key);
    if (!entry || now - entry.first > RESEND_WINDOW_MS) {
        resendRequests.set(key, { count: 1, first: now });
        if (resendRequests.size > 10000) resendRequests.delete(resendRequests.keys().next().value);
        return 0;
    }
    entry.count += 1;
    if (entry.count <= RESEND_MAX) return 0;
    return Math.max(1, Math.ceil((entry.first + RESEND_WINDOW_MS - now) / 1000));
};
const resendAllowed = (key) => resendWaitSeconds(key) === 0;

const registrationDetails = (body) => {
    const {
        name, email, password,
        dateOfBirth, gender, address, termsAccepted,
    } = body || {};
        const normalizedName = clean(name);
        const normalizedEmail = clean(email).toLowerCase();
        if (normalizedName.length < 2 || !/\p{L}/u.test(normalizedName)) {
            return { error: "Name must be at least 2 characters." };
        }
        if (!normalizedEmail) {
            return { error: "Email address is required." };
        }
        if (typeof password !== "string") {
            return { error: "Password is required." };
        }
        if (!EMAIL_PATTERN.test(normalizedEmail)) {
            return { error: "A valid email address is required." };
        }
        const passwordError = passwordPolicyError(password);
        if (passwordError) {
            return { error: passwordError };
        }

        if (!address || typeof address !== "object" || Array.isArray(address)) {
            return { error: "Address is required." };
        }
        const normalizedAddress = {
            state: clean(address.state),
            district: clean(address.district),
            cityOrTaluka: clean(address.cityOrTaluka),
            villageOrWard: clean(address.villageOrWard),
            line: clean(address.line),
            landmark: clean(address.landmark),
            pinCode: clean(address.pinCode),
        };
        if (
            !normalizedAddress.state ||
            !normalizedAddress.district ||
            !normalizedAddress.cityOrTaluka ||
            !normalizedAddress.line
        ) {
            return { error: "State, district, city or taluka, and complete address are required." };
        }
        if (!/^[1-9]\d{5}$/.test(normalizedAddress.pinCode)) {
            return { error: "PIN code must be 6 digits." };
        }
        const locationError = gujaratLocationError(normalizedAddress);
        if (locationError) return { error: locationError };
        if (termsAccepted !== true) {
            return { error: "You must accept the Terms and Conditions and Privacy Policy to register." };
        }

        const profile = { address: normalizedAddress, termsAccepted: true, termsAcceptedAt: new Date() };
        if (clean(dateOfBirth)) {
            const parsed = parseDateOfBirth(dateOfBirth);
            if (parsed.error) return { error: parsed.error };
            profile.dateOfBirth = parsed.value;
        }
        if (clean(gender)) {
            if (!GENDERS.includes(gender)) return { error: "Gender is not valid." };
            profile.gender = gender;
        }

    return {
        details: {
            email: normalizedEmail,
            name: normalizedName,
            password,
            ...profile,
        },
    };
};

const genericRegistrationResponse = {
    message: "If this email address can be registered, check your inbox for a verification code.",
    requiresVerification: true,
    requiresEmailVerification: true,
};

const register = async (req, res, next) => {
    const startedAt = Date.now();
    try {
        const { details, error } = registrationDetails(req.body);
        if (error) return res.status(400).json({ message: error });
        const { email: normalizedEmail } = details;
        if (!(await requireValidCaptcha(req, res))) return;
        if (!smtpConfigured()) {
            return res.status(503).json({
                message: "Email service is not available. Please try again later.",
                code: "EMAIL_UNAVAILABLE",
            });
        }
        const emailLimit = await consumeEmailRequest(normalizedEmail, "registration", clientIp(req));
        const existingUser = await User.exists({ email: normalizedEmail });
        if (emailLimit.allowed && !existingUser) {
            const emailVerification = newVerificationCode();
            const now = new Date();
            const update = {
                $set: {
                    verificationCodeHash: emailVerification.hash,
                    verificationExpires: emailVerification.expires,
                    expiresAt: new Date(now.getTime() + PENDING_REGISTRATION_TTL_MS),
                },
                $setOnInsert: { email: normalizedEmail, verificationAttempts: 0 },
                $unset: {
                    name: 1,
                    password: 1,
                    dateOfBirth: 1,
                    gender: 1,
                    address: 1,
                    termsAccepted: 1,
                    termsAcceptedAt: 1,
                },
            };
            const attemptLimit = {
                $or: [
                    { verificationAttempts: { $lt: EMAIL_CODE_MAX_ATTEMPTS } },
                    { verificationAttempts: { $exists: false } },
                ],
            };
            let pending;
            try {
                pending = await PendingRegistration.findOneAndUpdate(
                    { email: normalizedEmail, ...attemptLimit },
                    update,
                    { upsert: true, returnDocument: "after", runValidators: true, setDefaultsOnInsert: true }
                );
            } catch (updateError) {
                if (updateError.code !== 11000) throw updateError;
                pending = await PendingRegistration.findOneAndUpdate(
                    { email: normalizedEmail, ...attemptLimit },
                    update,
                    { returnDocument: "after", runValidators: true }
                );
                if (!pending) return res.status(202).json(genericRegistrationResponse);
            }
            if (pending) {
                deliverVerification({
                    email: pending.email,
                    name: "Citizen",
                    code: emailVerification.code,
                }).catch((deliveryError) => {
                    console.error(`Verification email delivery failed (${deliveryError.code || "SMTP_ERROR"}).`);
                });
            }
        }
        await waitForGenericEmailResponse(startedAt);
        return res.status(202).json(genericRegistrationResponse);
    } catch (error) {
        return next(error);
    }
};

const login = async (req, res, next) => {
    try {
        // "email" remains accepted for clients predating the identifier field.
        const raw = req.body?.identifier ?? req.body?.email;
        const identifier = typeof raw === "string" ? raw.trim().toLowerCase() : "";
        const { password } = req.body || {};
        if (!identifier || typeof password !== "string" || !password) {
            return res.status(400).json({ message: "Email and password are required." });
        }
        const ip = clientIp(req);
        const lock = await getCitizenLockStatus({ ip, identifier });
        if (lock.locked) {
            await recordCitizenBlocked({ ip, identifier });
            await auditCitizenBlocked(req, identifier);
            res.set("Retry-After", String(lock.retryAfterSeconds));
            return res.status(429).json({
                message: "Too many failed sign-in attempts. Please try again later.",
                code: "LOGIN_RATE_LIMITED",
                retryAfterSeconds: lock.retryAfterSeconds,
            });
        }
        if (!(await requireValidCaptcha(req, res, async () => {
            await recordCitizenLoginAttempt({ ip, identifier, reason: "captcha_failed" });
            await auditCitizenLogin(req, "failure", "captcha_failed", identifier);
        }))) return;

        const query = identifierQuery(identifier);
        const user = query ? await User.findOne(query).select("+password") : null;
        const passwordOk = await bcrypt.compare(password, user?.password || DUMMY_HASH);

        // This is the CITIZEN sign-in. Admin and manager accounts have their own endpoints (with CAPTCHA),
        // so here they get exactly the same answer as a wrong password: nothing reveals that the account
        // exists or what role it has.
        if (!user || !passwordOk || user.role !== "citizen") {
            await recordCitizenLoginAttempt({ ip, identifier, reason: "invalid_credentials" });
            await auditCitizenLogin(req, "failure", "invalid_credentials", identifier);
            return res.status(401).json({ message: "Invalid email or password.", code: "INVALID_CREDENTIALS" });
        }
        // A deactivated account must not receive a session (the auth middleware would reject every request anyway).
        // Same answer as a wrong password, like the staff sign-in, so it does not reveal that the account exists.
        if (user.isActive === false) {
            await auditCitizenLogin(req, "failure", "account_inactive", identifier, user);
            return res.status(401).json({ message: "Invalid email or password.", code: "INVALID_CREDENTIALS" });
        }

        // Only said AFTER the correct password, so it does not reveal accounts to a stranger.
        if (user.emailVerified === false) {
            await clearCitizenPairFailures({ ip, identifier });
            await auditCitizenLogin(req, "failure", "email_not_verified", identifier, user);
            return res.status(403).json({
                message: "Please verify your email address before signing in.",
                code: "EMAIL_NOT_VERIFIED",
            });
        }
        await clearCitizenPairFailures({ ip, identifier });
        await auditCitizenLogin(req, "success", undefined, identifier, user);
        return res.json(authResponse(user));
    } catch (error) {
        return next(error);
    }
};

const verifyEmailCode = async (req, res, next) => {
    try {
        const email = clean(req.body?.email).toLowerCase();
        const code = typeof req.body?.code === "string" ? req.body.code.trim() : "";
        const invalidResponse = {
            message: "The verification code is invalid, expired, or has reached its attempt limit.",
            code: "EMAIL_CODE_INVALID",
        };
        if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || !/^\d{6}$/.test(code)) {
            return res.status(400).json(invalidResponse);
        }

        const pending = await PendingRegistration.findOne({ email, expiresAt: { $gt: new Date() } })
            .select("+verificationCodeHash +verificationExpires +verificationAttempts");
        if (pending) {
            const { details, error: detailsError } = registrationDetails(req.body);
            if (detailsError || details.email !== email) return res.status(400).json(invalidResponse);
            const storedHash = pending.verificationCodeHash;
            const attempts = Number.isInteger(pending.verificationAttempts) ? pending.verificationAttempts : 0;
            const expires = pending.verificationExpires;
            if (
                !/^[a-f\d]{64}$/i.test(storedHash || "") ||
                !(expires instanceof Date) ||
                expires <= new Date() ||
                attempts >= EMAIL_CODE_MAX_ATTEMPTS
            ) {
                return res.status(400).json(invalidResponse);
            }

            const codeHash = crypto.createHash("sha256").update(code).digest("hex");
            const sameCode = crypto.timingSafeEqual(Buffer.from(codeHash, "hex"), Buffer.from(storedHash, "hex"));
            const attemptLimit = {
                verificationAttempts: { $lt: EMAIL_CODE_MAX_ATTEMPTS },
            };
            const claim = {
                _id: pending._id,
                verificationCodeHash: storedHash,
                verificationExpires: { $gt: new Date() },
                expiresAt: { $gt: new Date() },
                ...attemptLimit,
            };
            if (!sameCode) {
                await PendingRegistration.updateOne(claim, { $inc: { verificationAttempts: 1 } });
                return res.status(400).json(invalidResponse);
            }

            if (!pending.verifiedAt) {
                const markedVerified = await PendingRegistration.findOneAndUpdate(
                    { ...claim, verifiedAt: { $exists: false } },
                    { $set: { verifiedAt: new Date() } },
                    { returnDocument: "after" }
                );
                if (!markedVerified) {
                    const latest = await PendingRegistration.findById(pending._id);
                    if (!latest?.verifiedAt) return res.status(400).json(invalidResponse);
                }
            }

            let user;
            try {
                user = await User.create({
                    name: details.name,
                    email: pending.email,
                    password: await bcrypt.hash(details.password, 12),
                    role: "citizen",
                    dateOfBirth: details.dateOfBirth,
                    gender: details.gender,
                    address: details.address,
                    termsAccepted: true,
                    termsAcceptedAt: details.termsAcceptedAt,
                    emailVerified: true,
                });
            } catch (error) {
                if (error.code === 11000) {
                    // Two verify requests at the same moment (double click, two tabs): the other one created the
                    // account. If it is the same person (same password just submitted, created moments ago), answer
                    // with success instead of a false failure.
                    const created = await User.findOne({ email: pending.email, role: "citizen", emailVerified: true }).select("+password");
                    const justCreated = created && Date.now() - new Date(created.createdAt).getTime() < 2 * 60 * 1000;
                    if (justCreated && (await bcrypt.compare(details.password, created.password))) {
                        await PendingRegistration.deleteOne({ _id: pending._id });
                        return res.json(authResponse(created));
                    }
                    await PendingRegistration.deleteOne({ _id: pending._id });
                    return res.status(400).json(invalidResponse);
                }
                throw error;
            }
            await PendingRegistration.deleteOne({ _id: pending._id });
            await recordAudit(req, {
                event: "citizen_registered",
                user,
                targetType: "User",
                targetId: user._id,
                details: "Citizen account created after email verification.",
            });
            return res.json(authResponse(user));
        }

        // Existing accounts created before verification was required may still finish their legacy flow.
        const user = await User.findOne({ email, role: "citizen", emailVerified: false })
            .select("+emailVerificationTokenHash +emailVerificationExpires +emailVerificationAttempts +emailVerificationAttemptWindowExpires");
        const storedHash = user?.emailVerificationTokenHash;
        const expires = user?.emailVerificationExpires;
        let attempts = Number.isInteger(user?.emailVerificationAttempts) ? user.emailVerificationAttempts : 0;
        let attemptWindowExpires = user?.emailVerificationAttemptWindowExpires;
        if (user && attemptWindowExpires instanceof Date && attemptWindowExpires <= new Date()) {
            await User.updateOne(
                { _id: user._id, emailVerificationTokenHash: storedHash, emailVerificationAttemptWindowExpires: { $lte: new Date() } },
                { $set: { emailVerificationAttempts: 0 }, $unset: { emailVerificationAttemptWindowExpires: 1 } }
            );
            attempts = 0;
            attemptWindowExpires = undefined;
        }
        if (
            !user ||
            !/^[a-f\d]{64}$/i.test(storedHash || "") ||
            !(expires instanceof Date) ||
            expires <= new Date() ||
            attempts >= EMAIL_CODE_MAX_ATTEMPTS
        ) {
            return res.status(400).json(invalidResponse);
        }

        const codeHash = crypto.createHash("sha256").update(code).digest("hex");
        const sameCode = crypto.timingSafeEqual(Buffer.from(codeHash, "hex"), Buffer.from(storedHash, "hex"));
        const attemptLimit = {
            $or: [
                { emailVerificationAttempts: { $lt: EMAIL_CODE_MAX_ATTEMPTS } },
                { emailVerificationAttempts: { $exists: false } },
            ],
        };
        if (!sameCode) {
            await User.updateOne(
                {
                    _id: user._id,
                    emailVerified: false,
                    emailVerificationTokenHash: storedHash,
                    emailVerificationExpires: { $gt: new Date() },
                    ...attemptLimit,
                },
                {
                    $inc: { emailVerificationAttempts: 1 },
                    $set: {
                        emailVerificationAttemptWindowExpires:
                            attemptWindowExpires || new Date(Date.now() + EMAIL_CODE_ATTEMPT_WINDOW_MS),
                    },
                }
            );
            return res.status(400).json(invalidResponse);
        }

        const verified = await User.findOneAndUpdate(
            {
                _id: user._id,
                emailVerified: false,
                emailVerificationTokenHash: storedHash,
                emailVerificationExpires: { $gt: new Date() },
                ...attemptLimit,
            },
            {
                $set: { emailVerified: true, emailVerificationAttempts: 0 },
                $unset: {
                    emailVerificationTokenHash: "",
                    emailVerificationExpires: "",
                    emailVerificationAttemptWindowExpires: "",
                },
            },
            { returnDocument: "after" }
        );
        if (!verified) return res.status(400).json(invalidResponse);
        return res.json(authResponse(verified));
    } catch (error) {
        return next(error);
    }
};

const resendVerification = async (req, res, next) => {
    const generic = {
        message: "If this account is waiting for email verification, a new code has been sent.",
    };
    try {
        if (!smtpConfigured()) {
            return res.status(503).json({
                message: "Email service is not available. Please try again later.",
                code: "EMAIL_UNAVAILABLE",
            });
        }
        const raw = req.body?.identifier;
        const identifier = typeof raw === "string" ? raw.trim() : "";
        const query = identifier ? identifierQuery(identifier) : null;
        if (!query) return res.json(generic);
        // The limit is counted per IP + email text whether or not an account exists, so saying "too many
        // requests" reveals nothing about accounts. It stops the page from claiming a code was sent when
        // it was not.
        const waitSeconds = resendWaitSeconds(`${clientIp(req)}|${identifier.toLowerCase()}`);
        if (waitSeconds > 0) {
            res.set("Retry-After", String(waitSeconds));
            return res.status(429).json({
                message: "Too many verification requests. Please try again later.",
                code: "EMAIL_RATE_LIMITED",
                retryAfterSeconds: waitSeconds,
            });
        }

        const emailLimit = await consumeEmailRequest(identifier.toLowerCase(), "registration", clientIp(req));
        if (!emailLimit.allowed) return res.json(generic);

        const verification = newVerificationCode();
        const pending = await PendingRegistration.findOneAndUpdate(
            {
                ...query,
                expiresAt: { $gt: new Date() },
                $or: [
                    { verificationAttempts: { $lt: EMAIL_CODE_MAX_ATTEMPTS } },
                    { verificationAttempts: { $exists: false } },
                ],
            },
            {
                $set: {
                    verificationCodeHash: verification.hash,
                    verificationExpires: verification.expires,
                },
            },
            { returnDocument: "after" }
        );
        if (pending) {
            try {
                await deliverVerification({ email: pending.email, name: "Citizen", code: verification.code });
            } catch (error) {
                console.error(`Verification email delivery failed (${error.code || "SMTP_ERROR"}).`);
                return res.status(503).json({
                    message: "We could not send your verification code. Please try again later.",
                    code: "EMAIL_DELIVERY_FAILED",
                });
            }
        } else {
            const user = await User.findOne(query)
                .select("+emailVerificationTokenHash +emailVerificationExpires +emailVerificationAttempts +emailVerificationAttemptWindowExpires");
            if (user && user.role === "citizen" && user.emailVerified === false) {
                const attempts = Number.isInteger(user.emailVerificationAttempts) ? user.emailVerificationAttempts : 0;
                const attemptWindowExpires = user.emailVerificationAttemptWindowExpires;
                if (attempts >= EMAIL_CODE_MAX_ATTEMPTS) {
                    if (!(attemptWindowExpires instanceof Date)) {
                        user.emailVerificationAttemptWindowExpires = new Date(Date.now() + EMAIL_CODE_ATTEMPT_WINDOW_MS);
                        await user.save();
                        return res.json(generic);
                    }
                    if (attemptWindowExpires > new Date()) return res.json(generic);
                    user.emailVerificationAttempts = 0;
                    user.emailVerificationAttemptWindowExpires = undefined;
                }
                user.emailVerificationTokenHash = verification.hash;
                user.emailVerificationExpires = verification.expires;
                await user.save();
                try {
                    await deliverVerification({ email: user.email, name: user.name, code: verification.code });
                } catch (error) {
                    console.error(`Verification email delivery failed (${error.code || "SMTP_ERROR"}).`);
                    return res.status(503).json({
                        message: "We could not send your verification code. Please try again later.",
                        code: "EMAIL_DELIVERY_FAILED",
                    });
                }
            }
        }
        return res.json(generic); // same answer whether or not the account exists
    } catch (error) {
        return next(error);
    }
};

const getMe = (req, res) => res.json({
    user: req.user.role === "citizen" ? citizenProfile(req.user) : publicUser(req.user),
});

const updateCitizenProfile = async (req, res, next) => {
    try {
        const body = req.body;
        if (!body || typeof body !== "object" || Array.isArray(body)) {
            return res.status(400).json({ message: "Profile details are required." });
        }

        const updates = {};
        if (body.name !== undefined) {
            const name = clean(body.name);
            if (name.length < 2 || name.length > 120 || !/\p{L}/u.test(name)) {
                return res.status(400).json({ message: "Name must be between 2 and 120 characters." });
            }
            updates.name = name;
        }
        if (body.address !== undefined) {
            if (!body.address || typeof body.address !== "object" || Array.isArray(body.address)) {
                return res.status(400).json({ message: "Address details are invalid." });
            }
            const address = {
                state: clean(body.address.state),
                district: clean(body.address.district),
                cityOrTaluka: clean(body.address.cityOrTaluka),
                villageOrWard: clean(body.address.villageOrWard),
                line: clean(body.address.line),
                landmark: clean(body.address.landmark),
                pinCode: clean(body.address.pinCode),
            };
            if (!address.state || !address.district || !address.cityOrTaluka || !address.line) {
                return res.status(400).json({
                    message: "State, district, city or taluka, and complete address are required.",
                });
            }
            if (!/^[1-9]\d{5}$/.test(address.pinCode)) {
                return res.status(400).json({ message: "PIN code must be 6 digits." });
            }
            const locationError = gujaratLocationError(address);
            if (locationError) return res.status(400).json({ message: locationError });
            if (Object.values(address).some((value) => value.length > 250)) {
                return res.status(400).json({ message: "Address fields must be 250 characters or fewer." });
            }
            updates.address = address;
        }
        if (body.dateOfBirth !== undefined) {
            const parsed = parseDateOfBirth(body.dateOfBirth);
            if (parsed.error) return res.status(400).json({ message: parsed.error });
            updates.dateOfBirth = parsed.value; // null clears it
        }
        if (body.gender !== undefined) {
            const gender = clean(body.gender);
            if (gender && !GENDERS.includes(gender)) return res.status(400).json({ message: "Gender is not valid." });
            updates.gender = gender || null; // null clears it
        }
        if (!Object.keys(updates).length) {
            return res.status(400).json({ message: "Provide a name, address, date of birth or gender to update." });
        }

        const user = await User.findOne({ _id: req.user._id, role: "citizen" });
        if (!user) return res.status(404).json({ message: "Citizen account not found." });
        if (updates.name !== undefined) user.name = updates.name;
        if (updates.address !== undefined) user.address = updates.address;
        if (updates.dateOfBirth !== undefined) user.dateOfBirth = updates.dateOfBirth === null ? undefined : updates.dateOfBirth;
        if (updates.gender !== undefined) user.gender = updates.gender === null ? undefined : updates.gender;
        await user.save();
        return res.json({
            message: "Profile updated successfully.",
            user: citizenProfile(user),
        });
    } catch (error) {
        return next(error);
    }
};

// ---- Changing the account email address -------------------------------------------------------------
// 1) POST /api/auth/me/email-change   (signed-in citizen: new email + current password)
//    Emails a single-use link to the NEW address. Nothing changes on the account yet.
// 2) POST /api/auth/verify-email-change/:token   (the page the link opens calls this)
//    Switches the account to the new address. The link works for 60 minutes, once.
const EMAIL_CHANGE_TTL_MS = 60 * 60 * 1000;
// Signed-in citizen changes their own password. Needs the current password (so a stolen session cannot take over
// the account). Every other device is signed out; the answer carries a fresh token so THIS session keeps working.
const changePassword = async (req, res, next) => {
    try {
        const currentPassword = typeof req.body?.currentPassword === "string" ? req.body.currentPassword : "";
        const newPassword = typeof req.body?.newPassword === "string" ? req.body.newPassword : "";
        if (!currentPassword) {
            return res.status(400).json({ message: "Enter your current password." });
        }
        const passwordError = passwordPolicyError(newPassword);
        if (passwordError) return res.status(400).json({ message: passwordError });

        // Counts wrong passwords too, so this cannot be used to guess a password.
        const retryAfterSeconds = resendWaitSeconds(`${req.user._id}|change-password`);
        if (retryAfterSeconds) {
            res.set("Retry-After", String(retryAfterSeconds));
            return res.status(429).json({
                message: "Too many password change attempts. Please try again later.",
                code: "PASSWORD_RATE_LIMITED",
                retryAfterSeconds,
            });
        }

        const user = await User.findOne({ _id: req.user._id, role: "citizen" }).select("+password");
        if (!user) return res.status(404).json({ message: "Citizen account not found." });
        // A wrong password is a 400 (not 401): a 401 would make the browser think the login expired.
        if (!(await bcrypt.compare(currentPassword, user.password))) {
            return res.status(400).json({ message: "Current password is incorrect.", code: "INVALID_PASSWORD" });
        }
        if (newPassword === currentPassword) {
            return res.status(400).json({ message: "Choose a new password that is different from your current one." });
        }

        user.password = await bcrypt.hash(newPassword, 12);
        user.tokenVersion = (user.tokenVersion || 0) + 1;
        await user.save();
        await recordAudit(req, { event: "citizen_password_changed", user, details: "Password changed from the profile page. Other sessions were signed out." });
        return res.json({ message: "Your password has been changed.", ...authResponse(user) });
    } catch (error) {
        return next(error);
    }
};

const requestEmailChange = async (req, res, next) => {
    try {
        const email = clean(req.body?.email).toLowerCase();
        const currentPassword = typeof req.body?.currentPassword === "string" ? req.body.currentPassword : "";
        if (!EMAIL_PATTERN.test(email)) {
            return res.status(400).json({ message: "A valid email address is required." });
        }
        if (!currentPassword) {
            return res.status(400).json({ message: "Enter your current password to change your email address." });
        }
        if (!smtpConfigured()) {
            return res.status(503).json({
                message: "Verification email is temporarily unavailable. Please try again later.",
                code: "EMAIL_UNAVAILABLE",
            });
        }
        // Counts wrong passwords too, so this cannot be used to guess a password.
        const retryAfterSeconds = resendWaitSeconds(`${req.user._id}|email-change`);
        if (retryAfterSeconds) {
            res.set("Retry-After", String(retryAfterSeconds));
            return res.status(429).json({
                message: "Too many email change requests. Please try again later.",
                code: "EMAIL_RATE_LIMITED",
                retryAfterSeconds,
            });
        }

        const user = await User.findOne({ _id: req.user._id, role: "citizen" })
            .select("+password +pendingEmail +emailChangeTokenHash +emailChangeExpires");
        if (!user) return res.status(404).json({ message: "Citizen account not found." });

        // A wrong password is a 400 (not 401): a 401 would make the browser think the login expired.
        if (!(await bcrypt.compare(currentPassword, user.password))) {
            return res.status(400).json({ message: "Current password is incorrect.", code: "INVALID_PASSWORD" });
        }
        if (email === user.email) {
            return res.status(400).json({ message: "That is already your email address." });
        }
        if (await User.exists({ email, _id: { $ne: user._id } })) {
            return res.status(409).json({
                message: "An account with this email address already exists.",
                code: "EMAIL_EXISTS",
            });
        }

        const token = crypto.randomBytes(32).toString("hex");
        const tokenHash = crypto.createHash("sha256").update(token).digest("hex");
        user.pendingEmail = email;
        user.emailChangeTokenHash = tokenHash;
        user.emailChangeExpires = new Date(Date.now() + EMAIL_CHANGE_TTL_MS);
        await user.save();

        const clientUrl = getClientUrl();
        try {
            await sendEmailChangeVerificationEmail({
                email,
                name: user.name,
                verifyUrl: `${clientUrl}/verify-email-change/${token}`,
            });
        } catch (error) {
            await User.updateOne(
                { _id: user._id, emailChangeTokenHash: tokenHash },
                { $unset: { pendingEmail: 1, emailChangeTokenHash: 1, emailChangeExpires: 1 } }
            );
            console.error(`Email change verification email failed (${error.code || "SMTP_ERROR"}).`);
            return res.status(503).json({
                message: "We could not send the verification email. Check the address and try again.",
                code: "EMAIL_SEND_FAILED",
            });
        }

        return res.status(202).json({
            message: "A verification link has been sent to the new email address.",
            pendingEmail: email,
            expiresInSeconds: EMAIL_CHANGE_TTL_MS / 1000,
        });
    } catch (error) {
        return next(error);
    }
};

const verifyEmailChange = async (req, res, next) => {
    try {
        const token = typeof req.params.token === "string" ? req.params.token : "";
        const invalid = () => res.status(400).json({
            message: "This verification link is invalid or has expired. Please request a new one.",
            code: "INVALID_TOKEN",
        });
        if (!token) return invalid();

        const tokenHash = crypto.createHash("sha256").update(token).digest("hex");
        const user = await User.findOne({ emailChangeTokenHash: tokenHash, emailChangeExpires: { $gt: new Date() } })
            .select("+pendingEmail +emailChangeTokenHash +emailChangeExpires");
        if (!user || !user.pendingEmail) return invalid();

        const oldEmail = user.email;
        const newEmail = user.pendingEmail;
        // Someone may have registered this address while the link was waiting.
        if (await User.exists({ email: newEmail, _id: { $ne: user._id } })) {
            await User.updateOne(
                { _id: user._id },
                { $unset: { pendingEmail: 1, emailChangeTokenHash: 1, emailChangeExpires: 1 } }
            );
            return res.status(409).json({
                message: "An account with this email address already exists.",
                code: "EMAIL_EXISTS",
            });
        }

        user.email = newEmail;
        user.emailVerified = true;
        user.tokenVersion = (user.tokenVersion || 0) + 1;
        user.pendingEmail = undefined;
        user.emailChangeTokenHash = undefined;
        user.emailChangeExpires = undefined;
        try {
            await user.save();
        } catch (error) {
            if (error.code === 11000) {
                return res.status(409).json({
                    message: "An account with this email address already exists.",
                    code: "EMAIL_EXISTS",
                });
            }
            throw error;
        }

        // Public tracking matches on the e-mail stored on each grievance, so move the citizen's grievances to the new
        // address. The old address stops working for tracking and the new one starts working. If this fails the account
        // change still stands; scripts/sync-citizen-snapshot-email.js repairs any grievance that was missed.
        try {
            await Grievance.updateMany({ citizenId: user._id }, { $set: { "citizenSnapshot.email": newEmail } });
        } catch (error) {
            console.error(`Could not update grievance tracking email for user ${user._id}: ${error.message}`);
        }

        await recordAudit(req, {
            event: "citizen_email_changed",
            user,
            targetType: "User",
            targetId: user._id,
            details: "Citizen verified a new account email address.",
        });
        // Tell the old address. If this fails the change still stands.
        try {
            await sendEmailChangedNoticeEmail({ email: oldEmail, name: user.name, newEmail });
        } catch (error) {
            console.error(`Email change notice failed (${error.code || "SMTP_ERROR"}).`);
        }

        return res.json({ message: "Your email address has been updated.", email: user.email });
    } catch (error) {
        return next(error);
    }
};

// Gives an ACTIVE citizen a fresh 30-minute token, so a long form (five steps plus file uploads) is not cut off
// half way. The old token must still be valid (authenticate checked it, including tokenVersion), and the session
// can never be extended past MAX_SESSION_SECONDS after the original sign-in.
const refreshSession = async (req, res, next) => {
    try {
        const startedAt = Number(req.authPayload?.sat || req.authPayload?.iat || 0);
        const nowSeconds = Math.floor(Date.now() / 1000);
        if (!startedAt || nowSeconds - startedAt >= MAX_SESSION_SECONDS) {
            return res.status(401).json({
                message: "Your session has reached its maximum length. Please sign in again.",
                code: "SESSION_MAX_AGE",
            });
        }
        return res.json(authResponse(req.user, startedAt));
    } catch (error) {
        return next(error);
    }
};

const logout = async (req, res, next) => {
    try {
    if (req.user && req.user.role !== "citizen") await recordAudit(req, { event: "staff_logout" });
        await User.updateOne({ _id: req.user._id }, { $inc: { tokenVersion: 1 } });
        return res.json({ message: "Logged out successfully. All existing sessions have been revoked." });
    } catch (error) {
        return next(error);
    }
};

const forgotPasswordForRoles = async (req, res, next, roles, resetPath) => {
    const startedAt = Date.now();
    try {
        if (!(await requireValidCaptcha(req, res))) return;
        const email = typeof req.body?.email === "string"
            ? req.body.email.trim().toLowerCase()
            : "";
        const genericResponse = {
            message: "If an account exists for that email, reset instructions will be sent. If no email arrives shortly, check your spam folder or try again later.",
        };
        if (!smtpConfigured()) {
            return res.status(503).json({
                message: "Password reset email is temporarily unavailable. Please try again later.",
                code: "EMAIL_UNAVAILABLE",
            });
        }
        if (!EMAIL_PATTERN.test(email)) return res.status(202).json(genericResponse);
        const requestLimit = await consumeEmailRequest(
            email,
            roles.includes("citizen") ? "citizen-reset" : "staff-reset",
            clientIp(req)
        );
        if (!requestLimit.allowed) {
            await waitForGenericEmailResponse(startedAt);
            return res.status(202).json(genericResponse);
        }

        const resetToken = crypto.randomBytes(32).toString("hex");
        const tokenHash = crypto.createHash("sha256").update(resetToken).digest("hex");
        const user = await User.findOneAndUpdate(
            { email, role: { $in: roles } },
            {
                $set: {
                    passwordResetTokenHash: tokenHash,
                    passwordResetExpires: new Date(Date.now() + 30 * 60 * 1000),
                },
            },
            { returnDocument: "after", projection: { email: 1, name: 1 } }
        );

        if (user) {
            const clientUrl = getClientUrl();
            const resetUrl = `${clientUrl}${resetPath}/${resetToken}`;
            setImmediate(() => {
                sendPasswordResetEmail({ email: user.email, name: user.name, resetUrl }).catch(async (error) => {
                    try {
                        await User.updateOne(
                            { _id: user._id, passwordResetTokenHash: tokenHash },
                            { $unset: { passwordResetTokenHash: 1, passwordResetExpires: 1 } }
                        );
                    } catch (cleanupError) {
                        console.error(`Password reset token cleanup failed: ${cleanupError.message}`);
                    }
                    console.error(`Password reset email failed (${error.code || "SMTP_ERROR"}).`);
                });
            });
        }
        await waitForGenericEmailResponse(startedAt);
        return res.status(202).json(genericResponse);
    } catch (error) {
        return next(error);
    }
};

const forgotPassword = (req, res, next) =>
    forgotPasswordForRoles(req, res, next, ["citizen"], "/reset-password");
const forgotStaffPassword = (req, res, next) =>
    forgotPasswordForRoles(req, res, next, ["admin", "manager"], "/staff-reset-password");

const resetPasswordForRoles = async (req, res, next, roles) => {
    try {
        const token = typeof req.params.token === "string" ? req.params.token : "";
        const password = typeof req.body?.password === "string" ? req.body.password : "";
        if (!token) {
            return res.status(400).json({ message: "Password reset token is required." });
        }
        const passwordError = passwordPolicyError(password);
        if (passwordError) {
            return res.status(400).json({ message: passwordError });
        }

        const tokenHash = crypto.createHash("sha256").update(token).digest("hex");
        const user = await User.findOne({
            role: { $in: roles },
            passwordResetTokenHash: tokenHash,
            passwordResetExpires: { $gt: new Date() },
        }).select("+password +passwordResetTokenHash +passwordResetExpires");
        if (!user) {
            return res.status(400).json({ message: "Password reset token is invalid or expired." });
        }

        user.password = await bcrypt.hash(password, 12);
        // Signs out every device: tokens issued before this carry the old number (see middleware/auth.js).
        user.tokenVersion = (user.tokenVersion || 0) + 1;
        user.passwordResetTokenHash = undefined;
        user.passwordResetExpires = undefined;
        await user.save();
        await recordAudit(req, { event: "password_reset", user, details: "Password changed with an emailed reset link. All existing sessions were signed out." });
        return res.json({ message: "Password has been reset successfully." });
    } catch (error) {
        return next(error);
    }
};

const resetPassword = (req, res, next) =>
    resetPasswordForRoles(req, res, next, ["citizen"]);
const resetStaffPassword = (req, res, next) =>
    resetPasswordForRoles(req, res, next, ["admin", "manager"]);

// ---------- Admin login (CAPTCHA + admin-only) ----------

const getCaptcha = (req, res, next) => {
    res.set("Cache-Control", "no-store");
    if (process.env.NODE_ENV === "production") {
        return res.status(404).json({ message: "The local CAPTCHA is not available in production." });
    }
    try {
        return res.json(createCaptcha());
    } catch (error) {
        if (error.code === "CAPTCHA_CAPACITY") {
            res.set("Retry-After", "60");
            return res.status(503).json({ message: "CAPTCHA service is temporarily busy. Please try again." });
        }
        return next(error);
    }
};

// Writes ONE "blocked" row per IP + account per minute, so someone hammering a locked account
// cannot fill the database with log entries.
const recordBlocked = async (req, role, identifier, scope) => {
    const recent = await AuditLog.exists({
        event: "staff_login", outcome: "blocked", role, identifier, ip: clientIp(req),
        createdAt: { $gt: new Date(Date.now() - 60 * 1000) },
    });
    if (!recent) {
        await recordAudit(req, { event: "staff_login", outcome: "blocked", reason: `locked_${scope}`, role, identifier });
    }
};

const ADMIN_OTP_TTL_MS = 5 * 60 * 1000;
const ADMIN_OTP_RESEND_COOLDOWN_MS = 60 * 1000;
const ADMIN_OTP_MAX_ATTEMPTS = 5;
const ADMIN_OTP_MAX_RESENDS = 3;

const createAdminOtp = () => {
    const code = crypto.randomInt(0, 1000000).toString().padStart(6, "0");
    return {
        code,
        hash: crypto.createHash("sha256").update(code).digest("hex"),
    };
};

const sendAdminOtp = async (user, code) => sendAdminLoginOtpEmail({
    email: user.email,
    name: user.name,
    code,
});

// One login handler for every staff role (admin, manager). Each role gets its own endpoint, its own
// lock-out counters and its own generic error text, and an account of any other role is rejected
// with exactly the same answer as a wrong password.
//
// Order of checks: lock-out -> CAPTCHA -> credentials. Every attempt is written to the audit trail
// (utils/audit.js); the lock-out rules (utils/login-throttle.js) are calculated from those entries.
const createStaffLogin = (role, invalidMessage) => async (req, res, next) => {
    try {
        const { email, password } = req.body || {};
        const identifier = normalizeIdentifier(email);
        if (!identifier || typeof password !== "string" || !password) {
            return res.status(400).json({ message: "Email and password are required.", code: "MISSING_FIELDS" });
        }

        const lock = await getLockStatus({ ip: clientIp(req), role, identifier });
        if (lock.locked) {
            await recordBlocked(req, role, identifier, lock.scope);
            res.set("Retry-After", String(lock.retryAfterSeconds));
            return res.status(429).json({
                message: "Too many failed attempts. Try again later.",
                code: "TOO_MANY_ATTEMPTS",
                retryAfterSeconds: lock.retryAfterSeconds,
            });
        }

        // The CAPTCHA is checked first and is used up whether or not it was right.
        // A wrong CAPTCHA is logged but never counts against the ACCOUNT.
        if (!(await requireValidCaptcha(req, res, () =>
            recordAudit(req, { event: "staff_login", outcome: "failure", reason: "captcha_failed", role, identifier })
        ))) return;

        const user = await User.findOne({ email: identifier }).select("+password");
        const passwordOk = await bcrypt.compare(password, user ? user.password : DUMMY_HASH);

        // Same answer for "no such account", "wrong password" and "wrong role":
        // the page must not reveal which accounts exist or what role an account has.
        if (!user || !passwordOk || user.role !== role || user.isActive === false) {
            await recordAudit(req, { event: "staff_login", outcome: "failure", reason: "invalid_credentials", role, identifier });
            return res.status(401).json({ message: invalidMessage, code: "INVALID_CREDENTIALS" });
        }

        if (role === "admin") {
            if (!smtpConfigured()) {
                await recordAudit(req, { event: "staff_login", outcome: "failure", reason: "otp_email_unavailable", role, identifier, user });
                return res.status(503).json({
                    message: "Administrator verification email is unavailable. Please try again later.",
                    code: "OTP_EMAIL_UNAVAILABLE",
                });
            }
            if (!resendAllowed(`${clientIp(req)}|admin-login|${identifier}`)) {
                const retryAfterSeconds = RESEND_WINDOW_MS / 1000;
                res.set("Retry-After", String(retryAfterSeconds));
                await recordAudit(req, { event: "staff_login", outcome: "blocked", reason: "admin_otp_rate_limited", role, identifier });
                return res.status(429).json({
                    message: "Too many verification requests. Please try again later.",
                    code: "ADMIN_OTP_RATE_LIMITED",
                    retryAfterSeconds,
                });
            }

            const otp = createAdminOtp();
            const now = new Date();
            const challenge = await AdminLoginChallenge.create({
                userId: user._id,
                tokenVersion: user.tokenVersion || 0,
                codeHash: otp.hash,
                expiresAt: new Date(now.getTime() + ADMIN_OTP_TTL_MS),
                attempts: 0,
                resendCount: 0,
                resendAfter: new Date(now.getTime() + ADMIN_OTP_RESEND_COOLDOWN_MS),
            });
            try {
                await sendAdminOtp(user, otp.code);
            } catch (error) {
                await AdminLoginChallenge.deleteOne({ _id: challenge._id });
                console.error(`Admin login OTP delivery failed (${error.code || "SMTP_ERROR"}).`);
                await recordAudit(req, { event: "staff_login", outcome: "failure", reason: "otp_delivery_failed", role, identifier, user });
                return res.status(503).json({
                    message: "We could not send the administrator verification code. Please try again.",
                    code: "OTP_DELIVERY_FAILED",
                });
            }
            return res.status(202).json({
                requiresOtp: true,
                challengeId: challenge._id,
                expiresInSeconds: ADMIN_OTP_TTL_MS / 1000,
                resendAfterSeconds: ADMIN_OTP_RESEND_COOLDOWN_MS / 1000,
            });
        }

        await recordAudit(req, { event: "staff_login", outcome: "success", role, identifier, user });
        return res.json(authResponse(user));
    } catch (error) {
        return next(error);
    }
};

const verifyAdminLoginOtp = async (req, res, next) => {
    try {
        const challengeId = typeof req.body?.challengeId === "string" ? req.body.challengeId.trim() : "";
        const code = typeof req.body?.code === "string" ? req.body.code.trim() : "";
        const invalidResponse = {
            message: "The verification code is invalid, expired, or has reached its attempt limit.",
            code: "ADMIN_OTP_INVALID",
        };
        if (!/^[a-f\d]{24}$/i.test(challengeId) || !/^\d{6}$/.test(code)) {
            return res.status(400).json(invalidResponse);
        }

        const challenge = await AdminLoginChallenge.findOne({
            _id: challengeId,
            expiresAt: { $gt: new Date() },
        }).select("+codeHash +attempts");
        if (
            !challenge ||
            !/^[a-f\d]{64}$/i.test(challenge.codeHash || "") ||
            challenge.attempts >= ADMIN_OTP_MAX_ATTEMPTS
        ) {
            return res.status(400).json(invalidResponse);
        }

        const user = await User.findOne({
            _id: challenge.userId,
            role: "admin",
            isActive: { $ne: false },
        });
        if (!user || (user.tokenVersion || 0) !== challenge.tokenVersion) {
            await AdminLoginChallenge.deleteOne({ _id: challenge._id });
            return res.status(400).json(invalidResponse);
        }

        const codeHash = crypto.createHash("sha256").update(code).digest("hex");
        const sameCode = crypto.timingSafeEqual(Buffer.from(codeHash, "hex"), Buffer.from(challenge.codeHash, "hex"));
        const claim = {
            _id: challenge._id,
            codeHash: challenge.codeHash,
            expiresAt: { $gt: new Date() },
            attempts: { $lt: ADMIN_OTP_MAX_ATTEMPTS },
        };
        if (!sameCode) {
            await AdminLoginChallenge.updateOne(claim, { $inc: { attempts: 1 } });
            await recordAudit(req, {
                event: "staff_login",
                outcome: "failure",
                reason: "otp_invalid",
                role: "admin",
                identifier: user.email,
                user,
            });
            return res.status(400).json(invalidResponse);
        }

        const consumed = await AdminLoginChallenge.findOneAndDelete(claim);
        if (!consumed) return res.status(400).json(invalidResponse);

        const currentUser = await User.findOne({
            _id: user._id,
            role: "admin",
            isActive: { $ne: false },
        });
        if (!currentUser || (currentUser.tokenVersion || 0) !== challenge.tokenVersion) {
            return res.status(400).json(invalidResponse);
        }
        await recordAudit(req, {
            event: "staff_login",
            outcome: "success",
            role: "admin",
            identifier: currentUser.email,
            user: currentUser,
        });
        return res.json(authResponse(currentUser));
    } catch (error) {
        return next(error);
    }
};

const resendAdminLoginOtp = async (req, res, next) => {
    try {
        const challengeId = typeof req.body?.challengeId === "string" ? req.body.challengeId.trim() : "";
        const invalidResponse = {
            message: "The verification request is invalid or has expired.",
            code: "ADMIN_OTP_INVALID",
        };
        if (!/^[a-f\d]{24}$/i.test(challengeId)) return res.status(400).json(invalidResponse);
        if (!smtpConfigured()) {
            return res.status(503).json({
                message: "Administrator verification email is unavailable. Please try again later.",
                code: "OTP_EMAIL_UNAVAILABLE",
            });
        }
        if (!resendAllowed(`${clientIp(req)}|admin-otp-resend`)) {
            const retryAfterSeconds = RESEND_WINDOW_MS / 1000;
            res.set("Retry-After", String(retryAfterSeconds));
            return res.status(429).json({
                message: "Too many verification requests. Please try again later.",
                code: "ADMIN_OTP_RATE_LIMITED",
                retryAfterSeconds,
            });
        }

        const now = new Date();
        const challenge = await AdminLoginChallenge.findOne({
            _id: challengeId,
            expiresAt: { $gt: now },
        }).select("+resendAfter +resendCount");
        if (!challenge) return res.status(400).json(invalidResponse);
        if (challenge.resendCount >= ADMIN_OTP_MAX_RESENDS) {
            return res.status(429).json({
                message: "The verification code resend limit has been reached. Start a new login attempt.",
                code: "ADMIN_OTP_RESEND_LIMIT",
            });
        }
        if (challenge.resendAfter > now) {
            const retryAfterSeconds = Math.ceil((challenge.resendAfter.getTime() - now.getTime()) / 1000);
            res.set("Retry-After", String(retryAfterSeconds));
            return res.status(429).json({
                message: "Please wait before requesting another verification code.",
                code: "ADMIN_OTP_COOLDOWN",
                retryAfterSeconds,
            });
        }

        const user = await User.findOne({
            _id: challenge.userId,
            role: "admin",
            isActive: { $ne: false },
        });
        if (!user || (user.tokenVersion || 0) !== challenge.tokenVersion) {
            await AdminLoginChallenge.deleteOne({ _id: challenge._id });
            return res.status(400).json(invalidResponse);
        }

        const otp = createAdminOtp();
        const expiresAt = new Date(now.getTime() + ADMIN_OTP_TTL_MS);
        const resendAfter = new Date(now.getTime() + ADMIN_OTP_RESEND_COOLDOWN_MS);
        const refreshed = await AdminLoginChallenge.findOneAndUpdate(
            {
                _id: challenge._id,
                expiresAt: { $gt: now },
                resendAfter: { $lte: now },
                resendCount: { $lt: ADMIN_OTP_MAX_RESENDS },
            },
            {
                $set: {
                    codeHash: otp.hash,
                    expiresAt,
                    resendAfter,
                    attempts: 0,
                },
                $inc: { resendCount: 1 },
            },
            { returnDocument: "after" }
        );
        if (!refreshed) {
            return res.status(429).json({
                message: "Please wait before requesting another verification code.",
                code: "ADMIN_OTP_COOLDOWN",
                retryAfterSeconds: ADMIN_OTP_RESEND_COOLDOWN_MS / 1000,
            });
        }

        try {
            await sendAdminOtp(user, otp.code);
        } catch (error) {
            console.error(`Admin login OTP delivery failed (${error.code || "SMTP_ERROR"}).`);
            return res.status(503).json({
                message: "We could not send the administrator verification code. Please try again.",
                code: "OTP_DELIVERY_FAILED",
            });
        }
        return res.json({
            message: "A new verification code has been sent.",
            expiresInSeconds: ADMIN_OTP_TTL_MS / 1000,
            resendAfterSeconds: ADMIN_OTP_RESEND_COOLDOWN_MS / 1000,
        });
    } catch (error) {
        return next(error);
    }
};

const adminLogin = createStaffLogin("admin", "Invalid Admin ID or Password.");
const managerLogin = createStaffLogin("manager", "Invalid Manager ID or Password.");

module.exports = {
    refreshSession,
    register, login, getMe, logout, forgotPassword, forgotStaffPassword, resetPassword, resetStaffPassword,
    getCaptcha, adminLogin, managerLogin, updateCitizenProfile,
    verifyEmailCode, resendVerification, verifyAdminLoginOtp, resendAdminLoginOtp,
    requestEmailChange, verifyEmailChange, changePassword,
};
