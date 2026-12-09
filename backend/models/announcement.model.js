const mongoose = require("mongoose");

// A public announcement written by an administrator.
//
// Stored in its own collection because the existing "notifications" collection is one document PER USER
// (userId is required) and is tied to grievances; an announcement is one document for a whole audience.
//
// "status" only holds what an administrator decided: draft or published.
// Whether a published announcement is scheduled / active / expired is worked out from the dates every time
// (see utils/announcement-rules.js), so nothing has to run in the background to expire it.
// publishDate = the first moment it is visible (00:00 on the chosen day, India time).
// expiryDate  = the last moment it is visible (23:59:59.999 on the chosen day, India time).
// Deleting is a "soft" delete (isDeleted) so the audit trail can still say what an announcement was.
const announcementSchema = new mongoose.Schema(
    {
        title: { type: String, required: true, trim: true, minlength: 3, maxlength: 150 },
        description: { type: String, required: true, trim: true, minlength: 10, maxlength: 3000 },
        audience: { type: String, enum: ["all_citizens", "department"], required: true },
        departmentId: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "Department",
            required: function requiredForDepartment() { return this.audience === "department"; },
        },
        publishDate: { type: Date, required: true },
        expiryDate: { type: Date, required: true },
        status: { type: String, enum: ["draft", "published"], default: "draft", required: true },
        publishedAt: Date,
        // true = published with a future publication date and its in-app notifications are not sent yet.
        // Only announcements that carry this flag are picked up by the delivery timer (older records are never re-sent).
        notificationsPending: { type: Boolean, default: false },
        createdBy: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
        updatedBy: { type: mongoose.Schema.Types.ObjectId, ref: "User" },
        isDeleted: { type: Boolean, default: false },
        deletedAt: Date,
        deletedBy: { type: mongoose.Schema.Types.ObjectId, ref: "User" },
    },
    { timestamps: true }
);

// Admin list (newest first) and the public "what is active now" lookup.
announcementSchema.index({ isDeleted: 1, createdAt: -1 });
announcementSchema.index({ status: 1, isDeleted: 1, publishDate: 1, expiryDate: 1 });
announcementSchema.index({ departmentId: 1 }, { sparse: true });
announcementSchema.index({ notificationsPending: 1, publishDate: 1 }, { partialFilterExpression: { notificationsPending: true } });

module.exports = mongoose.model("Announcement", announcementSchema);
