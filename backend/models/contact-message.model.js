const mongoose = require("mongoose");

const contactMessageSchema = new mongoose.Schema({
    name: { type: String, required: true, trim: true, maxlength: 100 },
    email: { type: String, required: true, trim: true, lowercase: true, maxlength: 254 },
    mobileNumber: { type: String, trim: true, maxlength: 20 },
    subject: { type: String, required: true, trim: true, maxlength: 150 },
    message: { type: String, required: true, trim: true, maxlength: 5000 },
    status: { type: String, enum: ["new", "in_review", "responded", "closed"], default: "new" },
    adminResponse: { type: String, trim: true, maxlength: 5000 },
}, { timestamps: true });
contactMessageSchema.index({ createdAt: -1 });
contactMessageSchema.index({ status: 1, createdAt: -1 });
module.exports = mongoose.model("ContactMessage", contactMessageSchema);
