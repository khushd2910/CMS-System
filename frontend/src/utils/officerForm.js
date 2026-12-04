// Officer form rules. They mirror backend/controller/officer.controller.js, which stays the final judge.
export const OFFICER_LIMITS = { nameMin: 2, nameMax: 100, designationMin: 2, designationMax: 100, emailMax: 254 };

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const CONTACT_NUMBER_PATTERN = /^\+?[0-9][0-9\s().-]{6,19}$/;

export const EMPTY_OFFICER_FORM = {
  name: "",
  email: "",
  contactNumber: "",
  departmentId: "",
  designation: "",
  status: "active",
};

export function officerToForm(officer) {
  return {
    name: officer.name || "",
    email: officer.email || "",
    contactNumber: officer.contactNumber || "",
    departmentId: String(officer.departmentId?._id || officer.departmentId || ""),
    designation: officer.designation || "",
    status: officer.status === "inactive" ? "inactive" : "active",
  };
}

// Returns { fieldName: "message" } (empty object = valid). The contact number is optional.
export function validateOfficerForm(form) {
  const errors = {};
  const name = form.name.trim();
  if (!name) errors.name = "Enter the officer's full name.";
  else if (name.length < OFFICER_LIMITS.nameMin) errors.name = `Full name must be at least ${OFFICER_LIMITS.nameMin} characters.`;
  else if (name.length > OFFICER_LIMITS.nameMax) errors.name = `Full name must be ${OFFICER_LIMITS.nameMax} characters or fewer.`;

  const email = form.email.trim();
  if (!email) errors.email = "Enter the email address.";
  else if (email.length > OFFICER_LIMITS.emailMax || !EMAIL_PATTERN.test(email)) errors.email = "Enter a valid email address.";

  const contact = form.contactNumber.trim();
  if (contact && !CONTACT_NUMBER_PATTERN.test(contact)) errors.contactNumber = "Enter a valid contact number.";

  if (!form.departmentId) errors.departmentId = "Select a department.";

  const designation = form.designation.trim();
  if (!designation) errors.designation = "Enter the designation.";
  else if (designation.length < OFFICER_LIMITS.designationMin) errors.designation = `Designation must be at least ${OFFICER_LIMITS.designationMin} characters.`;
  else if (designation.length > OFFICER_LIMITS.designationMax) errors.designation = `Designation must be ${OFFICER_LIMITS.designationMax} characters or fewer.`;

  if (!["active", "inactive"].includes(form.status)) errors.status = "Select Active or Inactive.";
  return errors;
}

export const statusLabel = (status) => (status === "inactive" ? "Inactive" : "Active");

export const formatDateTime = (value) => (value ? new Date(value).toLocaleString() : "—");
