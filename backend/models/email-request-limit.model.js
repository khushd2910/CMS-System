const mongoose = require("mongoose");

const emailRequestLimitSchema = new mongoose.Schema(
    {
        key: { type: String, required: true, unique: true },
        count: { type: Number, required: true, min: 0 },
        windowExpiresAt: { type: Date, required: true },
        expiresAt: { type: Date, required: true },
    },
    { versionKey: false }
);

emailRequestLimitSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

module.exports = mongoose.model("EmailRequestLimit", emailRequestLimitSchema);
