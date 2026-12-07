const mongoose = require("mongoose");
const { REMARKS_MAX } = require("../utils/escalation-rules");

// Escalation record (Department Manager > Escalation Management, wireframe page 8).
//
// One document = ONE escalation event on ONE grievance. It is append-only: the application only creates these
// documents, so every earlier escalation stays readable for ever (same protection as the audit log).
//
// What is deliberately NOT here, because no business rule for it is approved yet (see utils/escalation-rules.js):
//   - no escalation level and no recipient / "higher authority" (nobody is told who receives the escalation),
//   - no SLA / due date / overdue flag,
//   - no new grievance status. The grievance itself (status, priority, department, history) is never changed.
const escalationSchema = new mongoose.Schema(
    {
        grievanceId: { type: mongoose.Schema.Types.ObjectId, ref: "Grievance", required: true },
        // The grievance's department when it was escalated (always the escalating manager's own department).
        departmentId: { type: mongoose.Schema.Types.ObjectId, ref: "Department", required: true },
        // The signed-in manager who escalated. Taken from the login token, never from the request body.
        escalatedBy: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
        remarks: { type: String, required: true, trim: true, minlength: 1, maxlength: REMARKS_MAX },
        // Snapshots, so the history still reads correctly after the grievance moves on.
        statusAtEscalation: { type: String, trim: true },
        priorityAtEscalation: { type: String, trim: true },
        // Officer who held the grievance at that moment (optional: a grievance may have no officer yet).
        officerAtEscalationId: { type: mongoose.Schema.Types.ObjectId, ref: "Officer" },
    },
    { timestamps: { createdAt: true, updatedAt: false } }
);

// ---- Append-only protection (same approach as audit-log.model.js) ------------------------------------------------
const IMMUTABLE_MESSAGE = "Escalation records cannot be modified or deleted.";
const refuse = function () { throw new Error(IMMUTABLE_MESSAGE); };
escalationSchema.pre(
    ["updateOne", "updateMany", "replaceOne", "findOneAndUpdate", "findOneAndReplace", "findOneAndDelete", "deleteOne", "deleteMany", "bulkWrite"],
    refuse
);
escalationSchema.pre("deleteOne", { document: true, query: false }, refuse);
escalationSchema.pre("save", function () { if (!this.isNew) throw new Error(IMMUTABLE_MESSAGE); });

escalationSchema.index({ departmentId: 1, createdAt: -1 });
escalationSchema.index({ grievanceId: 1, createdAt: -1 });

module.exports = mongoose.model("Escalation", escalationSchema);
