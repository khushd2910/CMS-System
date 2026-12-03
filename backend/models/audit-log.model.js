const mongoose = require("mongoose");
const { EVENTS, OUTCOMES } = require("../utils/audit");

// Append-only: the application only ever creates these documents.
const auditLogSchema = new mongoose.Schema(
    {
        event: { type: String, enum: EVENTS, required: true },
        outcome: { type: String, enum: OUTCOMES, default: "success" },
        // Short machine-readable cause for failures and blocks, e.g. "invalid_credentials".
        reason: String,
        // Who did it. Missing for a failed login (nobody is signed in); see "identifier".
        userId: { type: mongoose.Schema.Types.ObjectId, ref: "User" },
        role: String,
        // The e-mail / ID typed on the login form (lower-case, max 254 characters).
        identifier: String,
        // The record the action touched, e.g. targetType "Grievance" + its id.
        targetType: String,
        targetId: String,
        details: String,
        ip: String,
        userAgent: String,
    },
    { timestamps: { createdAt: true, updatedAt: false } }
);

// ---- Append-only protection ------------------------------------------------------------------------------
// The application only ever CREATES audit documents. These hooks make Mongoose refuse every update and delete
// path, so a future code change cannot edit or erase history by accident.
// Limit: this guards the application, not the database. Someone with direct database access (or the raw
// driver, e.g. AuditLog.collection) can still change data; production should also use a database user
// without update/delete rights on this collection (see AUDIT_RETENTION_RECOMMENDATION.md).
const IMMUTABLE_MESSAGE = "Audit log records cannot be modified or deleted.";
const refuse = function () { throw new Error(IMMUTABLE_MESSAGE); };
auditLogSchema.pre(
    ["updateOne", "updateMany", "replaceOne", "findOneAndUpdate", "findOneAndReplace", "findOneAndDelete", "deleteOne", "deleteMany", "bulkWrite"],
    refuse
);
auditLogSchema.pre("deleteOne", { document: true, query: false }, refuse);
auditLogSchema.pre("save", function () { if (!this.isNew) throw new Error(IMMUTABLE_MESSAGE); });

auditLogSchema.index({ createdAt: -1 });
// Event-type filter on the admin audit screen, and the record-history lookup (what happened to this grievance / user).
auditLogSchema.index({ event: 1, createdAt: -1 });
auditLogSchema.index({ targetType: 1, targetId: 1, createdAt: -1 });
auditLogSchema.index({ userId: 1, createdAt: -1 });
// Outcome filter and the success / failed / blocked counts on the Activity Logs screen.
auditLogSchema.index({ outcome: 1, createdAt: -1 });
// Used by the login lock-out checks (utils/login-throttle.js).
auditLogSchema.index({ event: 1, outcome: 1, reason: 1, identifier: 1, ip: 1, createdAt: -1 });

module.exports = mongoose.model("AuditLog", auditLogSchema);
