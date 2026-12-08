// Department Manager > Officer Management & Work Distribution: values and checks shared by the screen.
// The BACKEND (backend/utils/officer-assignment.js and the manager-officer controller) enforces every rule again;
// having them here only lets the screen show the right choices and messages before anything is sent.

export const REMARKS_MAX = 500; // same limit as the server

// Availability comes from the approved Active / Inactive staff status only. There is NO "Busy":
// that would need a workload threshold that nobody has approved.
const AVAILABILITY_LABELS = { available: "Available", inactive: "Inactive" };
export const availabilityLabel = (availability) => AVAILABILITY_LABELS[availability] || "Unknown";

export const casesLabel = (count) => `${count} active case${count === 1 ? "" : "s"}`;

// "OFF-001 - Neha Sharma (Deputy Director) - 3 active cases"
export function officerOptionLabel(officer) {
  const designation = officer.designation ? ` (${officer.designation})` : "";
  return `${officer.officerId} - ${officer.name}${designation} - ${casesLabel(officer.activeCases ?? 0)}`;
}

// Text under the "Officer Workload Summary" bar. The percentage is only shown when it can be calculated:
// assigned % = open grievances that have an officer / all open grievances of the department.
export function workloadCaption(workload) {
  if (!workload) return "";
  if (!workload.openGrievances) return "No open grievances in your department right now.";
  const percent = workload.assignedPercent === null || workload.assignedPercent === undefined ? "" : `${workload.assignedPercent}% Assigned - `;
  return `${percent}${workload.assignedToOfficers} of ${workload.openGrievances} open grievance${workload.openGrievances === 1 ? "" : "s"} ha${workload.assignedToOfficers === 1 ? "s" : "ve"} an officer.`;
}

// Width (0-100) of the coverage bar; empty when there is nothing to measure.
export const coverageWidth = (workload) =>
  workload && workload.openGrievances ? Math.min(100, Math.max(0, workload.assignedPercent ?? 0)) : 0;

// Form checks. Returns { field: message } - an empty object means the form can be sent.
export function validateAssignmentForm(form, { reassign = false, currentOfficerId = "" } = {}) {
  const errors = {};
  const remarks = String(form.remarks || "").trim();
  if (!form.grievanceId) errors.grievanceId = "Select a grievance.";
  if (!form.officerId) errors.officerId = "Select an officer.";
  else if (reassign && currentOfficerId && form.officerId === currentOfficerId) {
    errors.officerId = "Select a different officer. This grievance is already with that officer.";
  }
  if (reassign && !remarks) errors.remarks = "Reassignment remarks are required.";
  else if (remarks.length > REMARKS_MAX) errors.remarks = `Remarks must be ${REMARKS_MAX} characters or fewer.`;
  return errors;
}

export const EMPTY_ASSIGNMENT_FORM = { grievanceId: "", officerId: "", remarks: "" };

// "Reassigned" / "Assigned" and a plain sentence for one line of assignment history.
export function historyLine(entry) {
  const to = entry.officer ? entry.officer.officerId : "an officer";
  if (entry.type === "reassigned") {
    const from = entry.previousOfficer ? entry.previousOfficer.officerId : "the previous officer";
    return `Reassigned from ${from} to ${to}`;
  }
  return `Assigned to ${to}`;
}

const END_REASONS = {
  reassigned: "Replaced by another officer",
  department_changed: "Grievance moved to another department",
  officer_department_changed: "Officer moved to another department",
};
export const endReasonLabel = (reason) => END_REASONS[reason] || "";
