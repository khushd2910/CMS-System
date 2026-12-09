const dotenv = require("dotenv");
dotenv.config();

const express = require("express");
const cors = require("cors");
const compression = require("compression");
const mongoose = require("mongoose");
const connectDB = require("./config/db");
const authRoutes = require("./routes/auth.routes");
const departmentRoutes = require("./routes/department.routes");
const grievanceRoutes = require("./routes/grievance.routes");
const adminRoutes = require("./routes/admin.routes");
const managerRoutes = require("./routes/manager.routes");
const attachmentRoutes = require("./routes/attachment.routes");
const notificationRoutes = require("./routes/notification.routes");
const announcementRoutes = require("./routes/announcement.routes");
const publicRoutes = require("./routes/public.routes");
const contactRoutes = require("./routes/contact.routes");
const errorHandler = require("./middleware/error-handler");
const { globalApiLimiter } = require("./middleware/rate-limit");
const { parseTrustProxy } = require("./config/trust-proxy");
const { parseClientOrigins } = require("./utils/client-url");
const Attachment = require("./models/attachment.model");
const EmailRequestLimit = require("./models/email-request-limit.model");
const { deliverDueAnnouncements } = require("./utils/announcement-delivery");

const app=express();
// Needed behind a reverse proxy so req.ip is the visitor, not the proxy (see config/trust-proxy.js).
const trustProxy = parseTrustProxy(process.env.TRUST_PROXY);
if (trustProxy !== undefined) app.set("trust proxy", trustProxy);
const allowedOrigins = parseClientOrigins();
app.use(compression()); // gzip/deflate for JSON responses
// CORS runs BEFORE the rate limiter on purpose: (1) a "429 Too many requests" reply then carries the CORS headers, so the
// browser can read it and show the real message instead of a vague network error; (2) preflight (OPTIONS) requests are
// answered here and never count against the limit.
// exposedHeaders: without it a browser on another origin cannot read the export row count / "cut short" flag.
app.use(cors({
    origin: (origin, callback) => callback(null, !origin || allowedOrigins.includes(origin.replace(/\/$/, ""))),
    exposedHeaders: ["X-Export-Row-Count", "X-Export-Truncated", "Content-Disposition"],
}));
app.use(globalApiLimiter);
app.use((req, res, next) => {
    const unsafe = ["POST", "PUT", "PATCH", "DELETE"].includes(req.method);
    if (!unsafe) return next();
    const origin = req.get("origin");
    if (!origin) return next(); // non-browser clients and same-origin requests may omit Origin
    if (allowedOrigins.includes(origin.replace(/\/$/, ""))) return next();
    return res.status(403).json({ message: "Request origin is not allowed." });
});
app.use((req, res, next) => {
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("X-Frame-Options", "DENY");
    res.setHeader("Referrer-Policy", "strict-origin-when-cross-origin");
    res.setHeader("Permissions-Policy", "camera=(), microphone=(), geolocation=()");
    res.setHeader("Content-Security-Policy", "default-src 'none'; frame-ancestors 'none'; base-uri 'none'");
    // Only when the request really arrived over HTTPS (needs TRUST_PROXY behind a proxy), so local http development is unaffected.
    if (process.env.NODE_ENV === "production" && req.secure) {
        res.setHeader("Strict-Transport-Security", "max-age=15552000; includeSubDomains");
    }
    next();
});
app.use(express.json());

// Liveness: the process is up. Used by hosting platforms and uptime monitors. No database call, no secrets.
app.get("/", (req, res) => {
    res.json({ service: "Grievance Redressal Portal API", status: "ok" });
});
// Readiness: also checks the MongoDB connection (1 = connected). Returns 503 when the database is not reachable.
app.get("/api/health", (req, res) => {
    const databaseUp = mongoose.connection.readyState === 1;
    res.status(databaseUp ? 200 : 503).json({
        status: databaseUp ? "ok" : "degraded",
        database: databaseUp ? "connected" : "unavailable",
        uptimeSeconds: Math.round(process.uptime()),
    });
});
app.use("/api/auth", authRoutes);
app.use("/api/departments", departmentRoutes);
app.use("/api/grievances", grievanceRoutes);
app.use("/api/admin", adminRoutes);
app.use("/api/manager", managerRoutes);
app.use("/api", attachmentRoutes);
app.use("/api/notifications", notificationRoutes);
app.use("/api/announcements", announcementRoutes);
app.use("/api/public", publicRoutes);
app.use("/api/contact", contactRoutes);
app.use(errorHandler);

const PORT = process.env.PORT || 3000;

async function startServer() {
    if (process.env.NODE_ENV === "production") {
        const required = [
            ["TURNSTILE_SECRET_KEY", "Cloudflare Turnstile server verification"],
            ["TRUST_PROXY", "reverse-proxy visitor IP handling"],
            ["CLOUDINARY_CLOUD_NAME", "attachment storage"],
            ["CLOUDINARY_API_KEY", "attachment storage"],
            ["CLOUDINARY_API_SECRET", "attachment storage"],
        ];
        for (const [key, purpose] of required) {
            if (!process.env[key]) console.warn(`[config] ${key} is not set. Required for ${purpose} in production.`);
        }
    }
    if (process.env.NODE_ENV === "production" && trustProxy === undefined) {
        console.warn("[security] TRUST_PROXY is not set. If this server runs behind a proxy or load balancer, set TRUST_PROXY=1 (number of proxies) so IP-based lock-outs, the request rate limiter and the audit trail see the real visitor (otherwise every visitor shares ONE rate-limit bucket).");
    }
    if (process.env.NODE_ENV === "production" && !process.env.REDIS_URL) {
        console.warn("[security] REDIS_URL is not set. CAPTCHA/resend/rate-limit state can disagree across multiple Node.js instances.");
    }
    if (process.env.NODE_ENV === "production") {
        const secret = process.env.JWT_SECRET || "";
        if (secret.length < 32 || /replace-with|changeme|secret$/i.test(secret)) {
            console.warn("[security] JWT_SECRET is short or looks like a placeholder. Use a random value of at least 32 characters in production.");
        }
    }
    await connectDB();
    await Promise.all([Attachment.init(), EmailRequestLimit.init()]);
    app.listen(PORT, () => {
        console.log(`Server is running on port ${PORT}`);
    });
    // Sends the notifications of scheduled announcements once their publication day arrives.
    const sendDueAnnouncements = () => deliverDueAnnouncements().catch((error) => console.error(`[announcements] scheduled delivery failed: ${error.message}`));
    sendDueAnnouncements();
    setInterval(sendDueAnnouncements, 60 * 1000).unref();
}

if (require.main === module) {
    startServer().catch((error) => {
    console.error(`Failed to start server: ${error.message}`);
    process.exitCode=1;
    });
}

module.exports = { app, startServer };
