const mongoose = require("mongoose");

// Read state is stored ONLY as `readAt` (empty = unread). There is deliberately no stored `isRead` field.
// The API still returns a computed `isRead` boolean (see toJSON below) so the frontend does not change.
const notificationSchema = new mongoose.Schema({
    userId: {
        type: mongoose.Schema.Types.ObjectId,
        ref: "User",
        required: true,
    },
    grievanceId: {
        type: mongoose.Schema.Types.ObjectId,
        ref: "Grievance",
    },
    message: {
        type: String,
        required: true,
        trim: true,
    },
    readAt: { type: Date, default: null },
    createdAt: {
        type: Date,
        default: Date.now,
    },
});

notificationSchema.set("toJSON", {
    transform: (doc, ret) => {
        ret.isRead = Boolean(ret.readAt);
        return ret;
    },
});

// Notifications expire automatically so the collection does not grow forever. MongoDB's TTL monitor deletes a
// document once createdAt is older than NOTIFICATION_TTL_DAYS (default 180). Set it to 0 to switch expiry off.
// Changing the number later needs the old index dropped first (see docs note in CHANGES).
const ttlDays = Number.parseInt(process.env.NOTIFICATION_TTL_DAYS ?? "180", 10);
if (Number.isFinite(ttlDays) && ttlDays > 0) {
    notificationSchema.index({ createdAt: 1 }, { expireAfterSeconds: ttlDays * 24 * 60 * 60, name: "createdAt_ttl" });
}

notificationSchema.index({ userId: 1, createdAt: -1 });
notificationSchema.index({ userId: 1, readAt: 1 });

module.exports = mongoose.model("Notification", notificationSchema);
