const mongoose = require("mongoose");

const pendingRegistrationSchema = new mongoose.Schema(
    {
        email: {
            type: String,
            required: true,
            unique: true,
            lowercase: true,
            trim: true,
        },
        verificationCodeHash: {
            type: String,
            required: true,
            select: false,
        },
        verificationExpires: {
            type: Date,
            required: true,
            select: false,
        },
        verificationAttempts: {
            type: Number,
            default: 0,
            min: 0,
            select: false,
        },
        verifiedAt: Date,
        expiresAt: {
            type: Date,
            required: true,
        },
    },
    { timestamps: true }
);

pendingRegistrationSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

module.exports = mongoose.model("PendingRegistration", pendingRegistrationSchema);
