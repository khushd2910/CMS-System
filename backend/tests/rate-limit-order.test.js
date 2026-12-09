// A rate-limited reply must still carry CORS headers, and preflight (OPTIONS) requests must not use up the limit.
// No database needed: /api/health is answered without sign-in.
process.env.API_IP_RATE_LIMIT_MAX = "2";
process.env.CLIENT_URL = "http://localhost:5173";
process.env.NODE_ENV = "test";
process.env.JWT_SECRET = process.env.JWT_SECRET || "test-secret";
const assert = require("node:assert/strict");
const { app } = require("../index");

const server = app.listen(0, async () => {
    try {
        const url = `http://127.0.0.1:${server.address().port}/api/health`;
        const headers = { Origin: "http://localhost:5173" };
        const preflight = () => fetch(url, { method: "OPTIONS", headers: { ...headers, "Access-Control-Request-Method": "GET" } });
        for (let i = 0; i < 5; i += 1) assert.equal((await preflight()).status, 204, "preflight is never limited");
        await fetch(url, { headers });
        await fetch(url, { headers });
        const limited = await fetch(url, { headers });
        assert.equal(limited.status, 429, "the third request is over the limit of 2");
        assert.equal(limited.headers.get("access-control-allow-origin"), "http://localhost:5173", "the 429 reply carries CORS headers");
        assert.equal((await preflight()).status, 204, "preflight still works after the limit is reached");
        console.log("rate limiter order (CORS first, preflight free): 5 checks passed");
        await new Promise((resolve) => server.close(resolve));
    } catch (error) {
        console.error(error);
        process.exit(1);
    }
});
