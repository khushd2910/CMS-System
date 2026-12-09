const mongoose = require("mongoose");
const { STATUSES, PRIORITIES } = require("../utils/grievance-rules");

const locationSchema = new mongoose.Schema(
    {
        address: { type: String, trim: true },
        city: { type: String, trim: true },
        state: { type: String, trim: true },
        postalCode: { type: String, trim: true },
        latitude: Number,
        longitude: Number,
    },
    { _id: false }
);

const categoryDetailsSchema = new mongoose.Schema(
    {
        subcategory: { type: String, trim: true },
        otherDetails: { type: String, trim: true },
        natureOfGrievance: { type: String, trim: true },
        incidentDate: { type: String, trim: true },
    },
    { _id: false }
);

const incidentLocationSchema = new mongoose.Schema(
    {
        district: { type: String, trim: true },
        cityOrTaluka: { type: String, trim: true },
        villageOrWard: { type: String, trim: true },
        locality: { type: String, trim: true },
        landmark: { type: String, trim: true },
        locationType: { type: String, trim: true },
        additionalDetails: { type: String, trim: true },
    },
    { _id: false }
);

const submissionDetailsSchema = new mongoose.Schema(
    {
        expectedResolution: { type: String, trim: true },
        additionalRemarks: { type: String, trim: true },
        evidenceDescription: { type: String, trim: true },
    },
    { _id: false }
);

const citizenSnapshotSchema = new mongoose.Schema(
    {
        name: { type: String, trim: true },
        email: { type: String, trim: true, lowercase: true },
        address: { type: String, trim: true },
    },
    { _id: false }
);

const declarationSchema = new mongoose.Schema(
    {
        truth: { type: Boolean, required: true },
        review: { type: Boolean, required: true },
        recordedAt: { type: Date, default: Date.now },
    },
    { _id: false }
);

const grievanceSchema = new mongoose.Schema(
    {
        referenceNumber: {
            type: String,
            required: true,
            unique: true,
            trim: true,
        },
        title: {
            type: String,
            required: true,
            trim: true,
        },
        description: {
            type: String,
            required: true,
            trim: true,
        },
        category: {
            type: String,
            required: true,
            trim: true,
        },
        location: locationSchema,
        categoryDetails: categoryDetailsSchema,
        incidentLocation: incidentLocationSchema,
        submissionDetails: submissionDetailsSchema,
        citizenSnapshot: citizenSnapshotSchema,
        declarations: declarationSchema,
        // How many files the citizen chose to attach when submitting. Files upload after the grievance is saved,
        // so this lets the citizen page show a persistent "some files are missing" notice if an upload failed.
        expectedAttachmentCount: { type: Number, min: 0, max: 5, default: 0 },
        // Stable client-generated key used to make retries safe.
        idempotencyKey: { type: String, trim: true, select: false },
        // Fingerprint of the details sent with that key, so a retry with DIFFERENT details is refused instead of
        // silently returning the first grievance (see createGrievance).
        idempotencyHash: { type: String, select: false },
        citizenId: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "User",
            required: true,
        },
        // Department the citizen asked for. Required on new submissions; still only a hint.
        // It gives the department's manager NO access to the grievance.
        requestedDepartmentId: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "Department",
        },
        // Department that actually handles the grievance. Only an admin sets it
        // (PATCH /api/grievances/:id/assign-department).
        departmentId: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "Department",
        },
        status: {
            type: String,
            enum: STATUSES,
            default: "submitted",
        },
        priority: {
            type: String,
            enum: PRIORITIES,
            default: "medium",
        },
        resolvedAt: Date,
        // How many times the citizen has reopened this grievance, and when last (see REOPEN_LIMITS in grievance-rules).
        reopenCount: { type: Number, min: 0, default: 0 },
        lastReopenedAt: Date,
        // Set when the citizen withdraws the grievance (status becomes "closed"; no new status is added).
        withdrawnAt: Date,
        // Set when the citizen edits the title/description before staff have started reviewing.
        editedAt: Date,
        // One citizen rating once the grievance is resolved or closed.
        feedback: {
            rating: { type: Number, min: 1, max: 5 },
            comment: { type: String, trim: true, maxlength: 1000 },
            submittedAt: Date,
        },
    },
    { timestamps: true }
);

grievanceSchema.index({ citizenId: 1, createdAt: -1 });
grievanceSchema.index({ departmentId: 1, status: 1 });
// Admin dashboard: open / overdue counts and lists filter on status and sort by age.
grievanceSchema.index({ status: 1, createdAt: 1 });
// Admin list filtered by category (a manager's list is already narrowed by departmentId above), newest first.
grievanceSchema.index({ category: 1, createdAt: -1 });
// A sparse compound index would still index documents because citizenId is always present. Use a partial index so
// legacy/admin submissions without an idempotency key remain valid while keyed wizard submissions are unique.
grievanceSchema.index(
    { citizenId: 1, idempotencyKey: 1 },
    { unique: true, partialFilterExpression: { idempotencyKey: { $type: "string" } } }
);

module.exports = mongoose.model("Grievance", grievanceSchema);
