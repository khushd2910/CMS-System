// Checks email-only citizen sign-in and that a citizen User is created only after email verification.
// Run with: MONGO_URI=mongodb://127.0.0.1:27017 MONGO_DB_NAME=cms_test JWT_SECRET=test node tests/citizen-auth.test.js
// It WIPES the database it connects to, so it only runs when MONGO_DB_NAME contains "test".
process.env.JWT_SECRET = process.env.JWT_SECRET || "test-secret";
process.env.MONGO_DB_NAME = process.env.MONGO_DB_NAME || "cms_test";
process.env.MONGO_URI = process.env.MONGO_URI || "mongodb://127.0.0.1:27017";
process.env.NODE_ENV = "test";
process.env.TRUST_PROXY = "1";
process.env.SMTP_HOST = "smtp.test";
process.env.SMTP_USER = "sender@test.invalid";
process.env.SMTP_PASS = "test-only-password";
if (!/test/i.test(process.env.MONGO_DB_NAME)) {
    console.error(`Refusing to run: MONGO_DB_NAME "${process.env.MONGO_DB_NAME}" does not contain "test".`);
    process.exit(1);
}

const assert = require("node:assert/strict");
const bcrypt = require("bcryptjs");
const crypto = require("crypto");
const mongoose = require("mongoose");
const connectDB = require("../config/db");
const emailService = require("../utils/email");
const sentVerificationCodes = [];
let deliverVerificationCode = async (message) => sentVerificationCodes.push(message);
emailService.sendVerificationEmail = (message) => deliverVerificationCode(message);
let emailChangeUrl = "";
emailService.sendEmailChangeVerificationEmail = async ({ verifyUrl }) => { emailChangeUrl = verifyUrl; };
emailService.sendEmailChangedNoticeEmail = async () => {};
const { app } = require("../index");
const { User, PendingRegistration, Department, LoginAttempt, Grievance, Notification } = require("../models");
const { _createForTests } = require("../utils/captcha");
const { consumeEmailRequest, MAX_REQUESTS, MAX_REQUESTS_PER_IP } = require("../utils/email-request-limiter");

let server, base;
let ipSequence = 1;
const nextIp = () => `198.51.100.${ipSequence++}`;
const call = async (method, path, body, ip, token) => {
    const requestIp = ip || (path === "/api/auth/register" ? nextIp() : undefined);
    const res = await fetch(base + path, {
        method,
        headers: {
            "Content-Type": "application/json",
            ...(requestIp ? { "X-Forwarded-For": requestIp } : {}),
            ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: body ? JSON.stringify(body) : undefined,
    });
    return { status: res.status, body: await res.json().catch(() => ({})) };
};
const citizenLogin = (credentials, ip = nextIp()) => {
    const captcha = _createForTests("TEST");
    return call("POST", "/api/auth/login", {
        ...credentials,
        captchaId: captcha.id,
        captchaAnswer: "TEST",
    }, ip);
};
const registration = (overrides = {}) => {
    const captcha = _createForTests("TEST");
    return {
        name: "New Citizen",
        email: "new@t.in",
        password: "Passw0rd1!",
        address: {
            state: "Gujarat",
            district: "Ahmedabad",
            cityOrTaluka: "Bavla",
            line: "10 Main Road",
            pinCode: "382220",
        },
        termsAccepted: true,
        ...overrides,
        captchaId: captcha.id,
        captchaAnswer: "TEST",
    };
};
let passed = 0;
let citizenToken = "";
let verifiedCitizenDetails;
const check = async (name, fn) => {
    try { await fn(); passed++; console.log(`  ok   ${name}`); }
    catch (error) { console.log(`  FAIL ${name}\n       ${error.message}`); process.exitCode = 1; }
};

(async () => {
    await connectDB();
    await mongoose.connection.dropDatabase();
    await User.init();
    await PendingRegistration.init();
    await LoginAttempt.init();
    server = app.listen(0);
    base = `http://127.0.0.1:${server.address().port}`;

    const passwordHash = await bcrypt.hash("Passw0rd!", 4);
    const department = await Department.create({ name: "Water Supply" });
    await User.create([
        { name: "Admin", email: "admin@t.in", password: passwordHash, role: "admin" },
        { name: "Manager", email: "manager@t.in", password: passwordHash, role: "manager", departmentId: department._id },
        { name: "Citizen", email: "citizen@t.in", password: passwordHash, role: "citizen" },
    ]);

    await check("citizen sign-in accepts email and rejects mobile-number identifiers", async () => {
        const signedIn = await citizenLogin({ identifier: "citizen@t.in", password: "Passw0rd!" });
        assert.equal(signedIn.status, 200);
        assert.equal(signedIn.body.user.role, "citizen");
        citizenToken = signedIn.body.token;
        const mobileIdentifier = await citizenLogin({ identifier: "9876543210", password: "Passw0rd!" });
        assert.equal(mobileIdentifier.status, 401);
    });
    await check("citizen dashboard returns only the signed-in citizen's totals and recent items", async () => {
        const citizen = await User.findOne({ email: "citizen@t.in" });
        const other = await User.create({
            name: "Other Citizen",
            email: "other-citizen@t.in",
            role: "citizen",
            password: passwordHash,
        });
        const ownedGrievances = await Grievance.create([
            { referenceNumber: "GRV-CIT-001", title: "Submitted issue", description: "A citizen issue", category: "Roads", citizenId: citizen._id, status: "submitted" },
            { referenceNumber: "GRV-CIT-002", title: "Assigned issue", description: "A citizen issue", category: "Water", citizenId: citizen._id, status: "assigned" },
            { referenceNumber: "GRV-CIT-003", title: "Ongoing issue", description: "A citizen issue", category: "Water", citizenId: citizen._id, status: "in_progress" },
            { referenceNumber: "GRV-CIT-004", title: "Resolved issue", description: "A citizen issue", category: "Roads", citizenId: citizen._id, status: "resolved" },
            { referenceNumber: "GRV-OTHER-001", title: "Private issue", description: "Another citizen issue", category: "Roads", citizenId: other._id },
        ]);
        await Notification.create([
            { userId: citizen._id, grievanceId: ownedGrievances[0]._id, message: "Your grievance was received." },
            { userId: other._id, grievanceId: ownedGrievances[4]._id, message: "This belongs to another citizen." },
        ]);

        assert.equal((await call("GET", "/api/grievances/dashboard")).status, 401);
        const response = await call("GET", "/api/grievances/dashboard", undefined, undefined, citizenToken);
        assert.equal(response.status, 200);
        assert.deepEqual(response.body.stats, { total: 4, pending: 2, inProgress: 1, resolved: 1, rejected: 0, withdrawn: 0 });
        assert.equal(response.body.recentGrievances.length, 3);
        assert.equal(response.body.recentGrievances.some((item) => item.referenceNumber === "GRV-OTHER-001"), false);
        assert.equal(response.body.recentNotifications.length, 1);
        assert.equal(response.body.unreadCount, 1);
    });
    await check("citizens can update name and address but not their verified email", async () => {
        const response = await call("PATCH", "/api/auth/me", {
            name: "Updated Citizen",
            email: "changed@example.test",
            contactNumber: "123456789",
            address: {
                state: "Gujarat",
                district: "Ahmedabad",
                cityOrTaluka: "Bavla",
                line: "12 Updated Road",
                pinCode: "382220",
            },
        }, undefined, citizenToken);
        assert.equal(response.status, 200);
        assert.equal(response.body.user.name, "Updated Citizen");
        assert.equal(response.body.user.email, "citizen@t.in");
        const saved = await User.findOne({ email: "citizen@t.in" });
        assert.equal(saved.name, "Updated Citizen");
        assert.equal(saved.address.line, "12 Updated Road");
        assert.equal(saved.contactNumber, undefined);
        assert.equal(await User.exists({ email: "changed@example.test" }), null);

        const invalid = await call("PATCH", "/api/auth/me", {
            address: { state: "Gujarat", district: "Ahmedabad", cityOrTaluka: "Bavla", line: "Road", pinCode: "bad" },
        }, undefined, citizenToken);
        assert.equal(invalid.status, 400);
        const invalidDistrict = await call("PATCH", "/api/auth/me", {
            address: { state: "Gujarat", district: "Unknown District", cityOrTaluka: "Bavla", line: "12 Updated Road", pinCode: "382220" },
        }, undefined, citizenToken);
        assert.equal(invalidDistrict.status, 400);
    });
    await check("logout revokes the server-side session", async () => {
        assert.equal((await call("POST", "/api/auth/logout", {}, undefined, citizenToken)).status, 200);
        assert.equal((await call("GET", "/api/auth/me", undefined, undefined, citizenToken)).status, 401);
    });
    await check("staff accounts are refused on the citizen login endpoint", async () => {
        const wrong = await citizenLogin({ identifier: "citizen@t.in", password: "incorrect" });
        for (const email of ["admin@t.in", "manager@t.in", "unknown@t.in"]) {
            const response = await citizenLogin({ identifier: email, password: "Passw0rd!" });
            assert.equal(response.status, 401);
            assert.deepEqual(response.body, wrong.body);
        }
    });
    await check("citizen failed-login throttling locks a pair and clears after a successful sign-in", async () => {
        const ip = nextIp();
        for (let attempt = 0; attempt < 4; attempt++) {
            assert.equal((await citizenLogin({ identifier: "citizen@t.in", password: "incorrect" }, ip)).status, 401);
        }
        assert.equal((await citizenLogin({ identifier: "citizen@t.in", password: "Passw0rd!" }, ip)).status, 200);

        for (let attempt = 0; attempt < 4; attempt++) {
            assert.equal((await citizenLogin({ identifier: "citizen@t.in", password: "incorrect" }, ip)).status, 401);
        }
        assert.equal((await citizenLogin({ identifier: "citizen@t.in", password: "Passw0rd!" }, ip)).status, 200);

        const lockoutIp = nextIp();
        for (let attempt = 0; attempt < 5; attempt++) {
            assert.equal((await citizenLogin({ identifier: "citizen@t.in", password: "incorrect" }, lockoutIp)).status, 401);
        }
        const locked = await citizenLogin({ identifier: "citizen@t.in", password: "Passw0rd!" }, lockoutIp);
        assert.equal(locked.status, 429);
        assert.equal(locked.body.code, "LOGIN_RATE_LIMITED");
        assert.ok(locked.body.retryAfterSeconds > 0);
    });
    await check("failed attempts from many IPs do not lock a citizen account for everyone", async () => {
        for (let attempt = 0; attempt < 20; attempt += 1) {
            assert.equal((await citizenLogin({ identifier: "citizen@t.in", password: "incorrect" }, nextIp())).status, 401);
        }
        assert.equal((await citizenLogin({ identifier: "citizen@t.in", password: "Passw0rd!" }, nextIp())).status, 200);
    });
    await check("registration validates email, address, consent, and password", async () => {
        for (const body of [
            registration({ name: "A", email: "short-name@t.in" }),
            registration({ email: "bad-email" }),
            registration({ address: undefined }),
            registration({ address: { state: "Gujarat", district: "Ahmedabad", cityOrTaluka: "Bavla", line: "Road" } }),
            registration({ address: { state: "Gujarat", district: "Unknown District", cityOrTaluka: "Bavla", line: "10 Main Road", pinCode: "382220" } }),
            registration({ address: { state: "Gujarat", district: "Ahmedabad", cityOrTaluka: "Unknown City", line: "10 Main Road", pinCode: "382220" } }),
            registration({ termsAccepted: false }),
            registration({ password: "weak" }),
        ]) {
            assert.equal((await call("POST", "/api/auth/register", body)).status, 400);
        }
        const invalidCaptcha = await call("POST", "/api/auth/register", {
            ...registration({ email: "captcha-test@t.in" }),
            captchaAnswer: "WRONG",
        });
        assert.equal(invalidCaptcha.status, 400);
        assert.equal(invalidCaptcha.body.code, "CAPTCHA_INVALID");
    });
    await check("registration stores only a pending record before a valid email code", async () => {
        sentVerificationCodes.length = 0;
        const response = await call("POST", "/api/auth/register", registration({
            name: "Attacker Supplied Name",
            email: "verified@t.in",
            password: "Attacker-Pw2!",
        }));
        assert.equal(response.status, 202);
        assert.equal(response.body.requiresVerification, true);
        assert.equal(response.body.token, undefined);
        assert.equal(await User.exists({ email: "verified@t.in" }), null);
        await call("POST", "/api/auth/register", registration({
            name: "Another Attacker Name",
            email: "verified@t.in",
            password: "Another-Pw3!",
        }));
        assert.equal(await User.exists({ email: "verified@t.in" }), null);

        const pending = await PendingRegistration.findOne({ email: "verified@t.in" })
            .select("+password +verificationCodeHash +verificationExpires +verificationAttempts").lean();
        assert.ok(pending);
        assert.equal(pending.name, undefined);
        assert.equal(pending.password, undefined);
        assert.equal(pending.address, undefined);
        assert.equal(pending.termsAccepted, undefined);
        assert.match(sentVerificationCodes[0].code, /^\d{6}$/);
        assert.notEqual(pending.verificationCodeHash, sentVerificationCodes[0].code);
        verifiedCitizenDetails = {
            name: "Verified Citizen",
            email: "verified@t.in",
            password: "Victim-Pw4!",
            address: {
                state: "Gujarat",
                district: "Ahmedabad",
                cityOrTaluka: "Bavla",
                line: "10 Main Road",
                pinCode: "382220",
            },
            termsAccepted: true,
        };

        const invalidPassword = await citizenLogin({ identifier: "verified@t.in", password: "wrong" });
        assert.equal(invalidPassword.status, 401);
    });
    await check("resending does not reset verification attempts; verified details set the password", async () => {
        const wrongCode = "000000";
        for (let attempt = 0; attempt < 2; attempt++) {
            const invalid = await call("POST", "/api/auth/verify-email", {
                ...verifiedCitizenDetails,
                code: wrongCode,
            });
            assert.equal(invalid.status, 400);
        }
        const pending = await PendingRegistration.findOne({ email: "verified@t.in" })
            .select("+verificationAttempts");
        assert.equal(pending.verificationAttempts, 2);
        assert.equal(await User.exists({ email: "verified@t.in" }), null);
        assert.equal((await call("POST", "/api/auth/resend-verification", {
            identifier: "verified@t.in",
        })).status, 200);
        const resentPending = await PendingRegistration.findOne({ email: "verified@t.in" })
            .select("+verificationAttempts");
        assert.equal(resentPending.verificationAttempts, 2);
        const resentCode = sentVerificationCodes[sentVerificationCodes.length - 1].code;
        const verified = await call("POST", "/api/auth/verify-email", {
            ...verifiedCitizenDetails,
            code: resentCode,
        });
        assert.equal(verified.status, 200);
        assert.ok(verified.body.token);
        assert.equal(verified.body.user.email, "verified@t.in");
        assert.equal(verified.body.user.name, "Verified Citizen");
        assert.equal(await PendingRegistration.exists({ email: "verified@t.in" }), null);
        const user = await User.findOne({ email: "verified@t.in" });
        assert.equal(user.emailVerified, true);
        assert.equal((await citizenLogin({ identifier: "verified@t.in", password: "Victim-Pw4!" })).status, 200);
        assert.equal((await citizenLogin({ identifier: "verified@t.in", password: "Attacker-Pw2!" })).status, 401);
        assert.equal((await citizenLogin({ identifier: "verified@t.in", password: "Another-Pw3!" })).status, 401);
    });
    await check("legacy verification attempts stay capped and recover after their daily window", async () => {
        const code = crypto.randomInt(0, 1000000).toString().padStart(6, "0");
        await User.create({
            name: "Legacy Citizen",
            email: "legacy-unverified@t.in",
            password: await bcrypt.hash("Legacy-Pw5!", 4),
            role: "citizen",
            emailVerified: false,
            emailVerificationTokenHash: crypto.createHash("sha256").update(code).digest("hex"),
            emailVerificationExpires: new Date(Date.now() + 10 * 60 * 1000),
        });
        const wrongCode = code === "000000" ? "000001" : "000000";
        for (let attempt = 0; attempt < 5; attempt += 1) {
            assert.equal((await call("POST", "/api/auth/verify-email", {
                email: "legacy-unverified@t.in",
                code: wrongCode,
            })).status, 400);
        }
        const attempts = await User.findOne({ email: "legacy-unverified@t.in" })
            .select("+emailVerificationAttempts +emailVerificationAttemptWindowExpires");
        assert.equal(attempts.emailVerificationAttempts, 5);
        const sentBeforeResend = sentVerificationCodes.length;
        await call("POST", "/api/auth/resend-verification", { identifier: "legacy-unverified@t.in" });
        assert.equal(sentVerificationCodes.length, sentBeforeResend, "resending does not bypass the attempt cap");

        await User.updateOne({ email: "legacy-unverified@t.in" }, {
            emailVerificationAttemptWindowExpires: new Date(Date.now() - 1000),
        });
        assert.equal((await call("POST", "/api/auth/resend-verification", {
            identifier: "legacy-unverified@t.in",
        })).status, 200);
        const resentCode = sentVerificationCodes[sentVerificationCodes.length - 1].code;
        const verified = await call("POST", "/api/auth/verify-email", {
            email: "legacy-unverified@t.in",
            code: resentCode,
        });
        assert.equal(verified.status, 200);
        assert.equal(verified.body.user.email, "legacy-unverified@t.in");
    });
    await check("staff reset endpoint cannot reset a citizen account", async () => {
        const raw = crypto.randomBytes(16).toString("hex");
        await User.updateOne({ email: "verified@t.in" }, {
            passwordResetTokenHash: crypto.createHash("sha256").update(raw).digest("hex"),
            passwordResetExpires: new Date(Date.now() + 60000),
        });
        const password = "Staff-Reset9!";
        assert.equal((await call("POST", `/api/auth/staff/reset-password/${raw}`, { password })).status, 400);
        assert.equal((await call("POST", `/api/auth/reset-password/${raw}`, { password })).status, 200);
    });
    await check("verifying an email change revokes every existing session", async () => {
        const password = "Staff-Reset9!";
        const first = await citizenLogin({ identifier: "verified@t.in", password });
        const second = await citizenLogin({ identifier: "verified@t.in", password });
        assert.equal(first.status, 200);
        assert.equal(second.status, 200);
        const requested = await call("POST", "/api/auth/me/email-change", {
            email: "changed-verified@t.in",
            currentPassword: password,
        }, undefined, first.body.token);
        assert.equal(requested.status, 202);
        const token = emailChangeUrl.split("/").pop();
        assert.match(token, /^[a-f\d]{64}$/);
        assert.equal((await call("POST", `/api/auth/verify-email-change/${token}`)).status, 200);
        assert.equal((await call("GET", "/api/auth/me", undefined, undefined, first.body.token)).status, 401);
        assert.equal((await call("GET", "/api/auth/me", undefined, undefined, second.body.token)).status, 401);
        assert.equal(await User.exists({ email: "verified@t.in" }), null);
        assert.ok(await User.exists({ email: "changed-verified@t.in" }));
    });
    await check("verification attempts remain capped across resent codes", async () => {
        await call("POST", "/api/auth/register", registration({ email: "exhausted@t.in" }));
        const details = registration({ email: "exhausted@t.in" });
        const codesBefore = sentVerificationCodes.length;
        const code = sentVerificationCodes[sentVerificationCodes.length - 1].code;
        for (let attempt = 0; attempt < 5; attempt += 1) {
            const wrong = code === "000000" ? "000001" : "000000";
            assert.equal((await call("POST", "/api/auth/verify-email", { ...details, code: wrong })).status, 400);
        }
        assert.equal((await PendingRegistration.findOne({ email: "exhausted@t.in" }).select("+verificationAttempts")).verificationAttempts, 5);
        await call("POST", "/api/auth/resend-verification", { identifier: "exhausted@t.in" });
        assert.equal(sentVerificationCodes.length, codesBefore, "resend does not issue another guessable code after the attempt limit");
        assert.ok(await PendingRegistration.exists({ email: "exhausted@t.in" }));
        await PendingRegistration.deleteOne({ email: "exhausted@t.in" });
    });
    await check("registration does not reveal whether an email already exists", async () => {
        const response = await call("POST", "/api/auth/register", registration({ email: "citizen@t.in" }));
        assert.equal(response.status, 202);
        assert.equal(response.body.requiresVerification, true);
    });
    await check("email delivery failure leaves no User account and pending registration can be resent", async () => {
        deliverVerificationCode = async () => {
            throw Object.assign(new Error("test SMTP failure"), { code: "ETEST" });
        };
        const failed = await call("POST", "/api/auth/register", registration({ email: "retry@t.in" }));
        assert.equal(failed.status, 202);
        assert.equal(await User.exists({ email: "retry@t.in" }), null);
        assert.ok(await PendingRegistration.exists({ email: "retry@t.in" }));

        deliverVerificationCode = async (message) => sentVerificationCodes.push(message);
        assert.equal((await call("POST", "/api/auth/resend-verification", { identifier: "retry@t.in" })).status, 200);
        const code = sentVerificationCodes[sentVerificationCodes.length - 1].code;
        const verified = await call("POST", "/api/auth/verify-email", {
            ...registration({ email: "retry@t.in" }),
            code,
        });
        assert.equal(verified.status, 200);
        assert.ok(await User.exists({ email: "retry@t.in" }));
    });
    await check("missing SMTP settings do not persist a pending registration or a User", async () => {
        delete process.env.SMTP_HOST;
        const response = await call("POST", "/api/auth/register", registration({ email: "no-smtp@t.in" }));
        process.env.SMTP_HOST = "smtp.test";
        assert.equal(response.status, 503);
        assert.equal(response.body.code, "EMAIL_UNAVAILABLE");
        assert.equal(await PendingRegistration.exists({ email: "no-smtp@t.in" }), null);
        assert.equal(await User.exists({ email: "no-smtp@t.in" }), null);
    });
    await check("resend verification says so when the request limit is reached", async () => {
        const ip = "192.0.2.44";
        for (let attempt = 0; attempt < 5; attempt++) {
            assert.equal((await call("POST", "/api/auth/resend-verification", { identifier: "limit@t.in" }, ip)).status, 200);
        }
        const limited = await call("POST", "/api/auth/resend-verification", { identifier: "limit@t.in" }, ip);
        assert.equal(limited.status, 429);
        assert.equal(limited.body.code, "EMAIL_RATE_LIMITED");
        assert.ok(limited.body.retryAfterSeconds > 0);
    });
    await check("email request limits cap both an address and its requesting IP", async () => {
        for (let attempt = 0; attempt < MAX_REQUESTS; attempt += 1) {
            assert.equal((await consumeEmailRequest(`target-${attempt}@t.in`, "registration", "203.0.113.8")).allowed, true);
        }
        for (let attempt = MAX_REQUESTS; attempt < MAX_REQUESTS_PER_IP; attempt += 1) {
            assert.equal((await consumeEmailRequest(`target-${attempt}@t.in`, "registration", "203.0.113.8")).allowed, true);
        }
        assert.equal((await consumeEmailRequest("last-target@t.in", "registration", "203.0.113.8")).allowed, false);
        assert.equal((await consumeEmailRequest("reset-target@t.in", "staff-reset", "203.0.113.8")).allowed, false);
        for (let attempt = 0; attempt < MAX_REQUESTS; attempt += 1) {
            assert.equal((await consumeEmailRequest("capped@t.in", "citizen-reset", "203.0.113.9")).allowed, true);
        }
        assert.equal((await consumeEmailRequest("capped@t.in", "citizen-reset", "203.0.113.9")).allowed, false);
    });
    await check("the old link-based verification endpoint is gone", async () => {
        // It used to accept any string as a "token", with no attempt limit. Only the six-digit code flow remains.
        assert.equal((await call("POST", "/api/auth/verify-email/123456")).status, 404);
        assert.equal((await call("POST", `/api/auth/verify-email/${"t".repeat(64)}`)).status, 404);
    });

    console.log(`\n${passed} checks passed`);
    server.close();
    await mongoose.disconnect();
})().catch(async (error) => {
    console.error(error);
    process.exitCode = 1;
    await mongoose.disconnect();
});
