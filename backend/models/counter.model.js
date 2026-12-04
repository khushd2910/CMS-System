const mongoose = require("mongoose");

// A named, ever-increasing counter. Used to hand out human-readable IDs such as OFF-001 safely:
// the increment is a single atomic database operation, so two admins creating officers at the same
// moment can never receive the same number.
const counterSchema = new mongoose.Schema({
    _id: { type: String, required: true }, // e.g. "officer"
    seq: { type: Number, default: 0, min: 0 },
});

module.exports = mongoose.model("Counter", counterSchema);
