const mongoose = require("mongoose");

// Officer-level assignment of a grievance (Department Manager > Officer Management & Work Distribution).
//
// One document = one period during which ONE officer was responsible for ONE grievance.
// A grievance has at most one CURRENT assignment (isCurrent = true). Reassigning never overwrites or deletes:
// the current document is closed (isCurrent false + endedAt / endedBy / endReason) and a NEW document is created,
// pointing back at the one it replaced. So the full chain of officers stays readable for ever.
//
// The grievance itself is NOT changed by this collection: status, status history, department and reference
// number stay exactly as before. Officers are staff records (no login), so nothing here notifies an Officer.
const officerAssignmentSchema = new mongoose.Schema(
    {
        grievanceId: { type: mongoose.Schema.Types.ObjectId, ref: "Grievance", required: true },
        officerId: { type: mongoose.Schema.Types.ObjectId, ref: "Officer", required: true },
        // Department of the Manager who made the assignment (= the grievance's and the officer's department then).
        departmentId: { type: mongoose.Schema.Types.ObjectId, ref: "Department", required: true },
        assignedBy: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
        // "assigned" = first officer for this period, "reassigned" = replaced an earlier officer.
        type: { type: String, enum: ["assigned", "reassigned"], required: true },
        // Optional on a first assignment, mandatory (checked by the controller) on a reassignment.
        remarks: { type: String, trim: true, maxlength: 500 },
        // Set on type "reassigned": the record that was replaced and the officer who held it.
        previousAssignmentId: { type: mongoose.Schema.Types.ObjectId, ref: "OfficerAssignment" },
        previousOfficerId: { type: mongoose.Schema.Types.ObjectId, ref: "Officer" },
        assignedAt: { type: Date, default: Date.now },
        isCurrent: { type: Boolean, default: true },
        endedAt: Date,
        endedBy: { type: mongoose.Schema.Types.ObjectId, ref: "User" },
        // "reassigned": the manager replaced the officer. "department_changed": an admin moved the grievance.
        // "officer_department_changed": an admin moved the officer's staff record to another department.
            endReason: { type: String, enum: ["reassigned", "department_changed", "officer_department_changed"] },
    },
    { timestamps: true }
);

// The database itself refuses a second CURRENT assignment for the same grievance (two managers clicking at once).
officerAssignmentSchema.index(
    { grievanceId: 1 },
    { unique: true, partialFilterExpression: { isCurrent: true }, name: "one_current_assignment_per_grievance" }
);
officerAssignmentSchema.index({ departmentId: 1, isCurrent: 1 });
officerAssignmentSchema.index({ officerId: 1, assignedAt: -1 });
officerAssignmentSchema.index({ grievanceId: 1, assignedAt: -1 });

module.exports = mongoose.model("OfficerAssignment", officerAssignmentSchema);
