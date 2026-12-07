const mongoose = require("mongoose");

const attachmentSchema = new mongoose.Schema({
    grievanceId: {
        type: mongoose.Schema.Types.ObjectId,
        ref: "Grievance",
        required: true,
    },
    uploadedBy: {
        type: mongoose.Schema.Types.ObjectId,
        ref: "User",
        required: true,
    },
    fileName: {
        type: String,
        required: true,
        trim: true,
    },
    fileUrl: {
        type: String,
        trim: true,
    },
    publicId: {
        type: String,
        required: true,
        trim: true,
    },
    slot: {
        type: Number,
        min: 0,
        max: 4,
        select: false,
    },
    fileType: {
        type: String,
        trim: true,
    },
    resourceType: {
        type: String,
        trim: true,
        default: "image",
    },
    uploadedAt: {
        type: Date,
        default: Date.now,
    },
});

attachmentSchema.index({ grievanceId: 1, uploadedAt: -1 });
attachmentSchema.index(
    { grievanceId: 1, slot: 1 },
    { unique: true, partialFilterExpression: { slot: { $type: "number" } } }
);

module.exports = mongoose.model("Attachment", attachmentSchema);
