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

notificationSchema.index({ userId: 1, createdAt: -1 });
notificationSchema.index({ userId: 1, readAt: 1 });

module.exports = mongoose.model("Notification", notificationSchema);
