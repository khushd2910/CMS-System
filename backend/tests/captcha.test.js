const assert = require("node:assert/strict");
const { verifyHumanChallenge } = require("../utils/captcha");
const { getCaptcha } = require("../controller/auth.controller");

(async () => {
    const originalFetch = global.fetch;
    const originalMode = process.env.NODE_ENV;
    const originalSecret = process.env.TURNSTILE_SECRET_KEY;
    try {
        process.env.NODE_ENV = "production";
        process.env.TURNSTILE_SECRET_KEY = "test-secret";
        let responseStatus = 200;
        const response = {
            headers: {},
            set(name, value) {
                this.headers[name] = value;
                return this;
            },
            status(status) {
                responseStatus = status;
                return this;
            },
            json(payload) {
                this.payload = payload;
                return this;
            },
        };
        getCaptcha({}, response, (error) => { throw error; });
        assert.equal(responseStatus, 404, "production must not issue local CAPTCHA challenges");
        assert.equal(response.headers["Cache-Control"], "no-store");

        global.fetch = async (url, options) => {
            assert.equal(url, "https://challenges.cloudflare.com/turnstile/v0/siteverify");
            const body = new URLSearchParams(options.body);
            assert.equal(body.get("secret"), "test-secret");
            assert.equal(body.get("response"), "valid-token");
            assert.equal(body.get("remoteip"), "203.0.113.10");
            return { ok: true, json: async () => ({ success: true }) };
        };
        assert.deepEqual(await verifyHumanChallenge({
            id: "turnstile",
            answer: "valid-token",
            ip: "203.0.113.10",
        }), { verified: true });

        global.fetch = async () => ({ ok: true, json: async () => ({ success: false }) });
        assert.deepEqual(await verifyHumanChallenge({
            id: "turnstile",
            answer: "invalid-token",
        }), { verified: false });

        global.fetch = async () => { throw new Error("offline"); };
        assert.deepEqual(await verifyHumanChallenge({
            id: "turnstile",
            answer: "valid-token",
        }), { verified: false, unavailable: true });

        delete process.env.TURNSTILE_SECRET_KEY;
        assert.deepEqual(await verifyHumanChallenge({
            id: "turnstile",
            answer: "valid-token",
        }), { verified: false, unavailable: true });
        assert.deepEqual(await verifyHumanChallenge({
            id: "legacy-id",
            answer: "anything",
        }), { verified: false }, "production must not accept the OCR-readable local challenge");
        console.log("Turnstile verification: 6 checks passed");
    } finally {
        global.fetch = originalFetch;
        if (originalMode === undefined) delete process.env.NODE_ENV;
        else process.env.NODE_ENV = originalMode;
        if (originalSecret === undefined) delete process.env.TURNSTILE_SECRET_KEY;
        else process.env.TURNSTILE_SECRET_KEY = originalSecret;
    }
})().catch((error) => {
    console.error(error);
    process.exitCode = 1;
});
