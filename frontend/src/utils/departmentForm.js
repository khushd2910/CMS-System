// Department form rules. They mirror backend/controller/department.controller.js, which stays the final judge.
export const DEPARTMENT_LIMITS = { nameMin: 2, nameMax: 100, descriptionMax: 1000 };

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const CONTACT_NUMBER_PATTERN = /^\+?[0-9][0-9\s().-]{6,19}$/;
const CODE_PATTERN = /^[A-Z0-9][A-Z0-9_-]{1,19}$/;

export const EMPTY_DEPARTMENT_FORM = { name: "", description: "", contactEmail: "", contactNumber: "", isActive: true };

export function departmentToForm(department) {
  return {
    name: department.name || "",
    description: department.description || "",
    contactEmail: department.contactEmail || "",
    contactNumber: department.contactNumber || "",
    isActive: department.isActive !== false,
  };
}

// Returns { fieldName: "message" } (empty object = valid). Contact details are optional: not every department has both.
export function validateDepartmentForm(form) {
  const errors = {};
  const name = form.name.trim();
  if (!name) errors.name = "Enter the department name.";
  else if (name.length < DEPARTMENT_LIMITS.nameMin) errors.name = `Department name must be at least ${DEPARTMENT_LIMITS.nameMin} characters.`;
  else if (name.length > DEPARTMENT_LIMITS.nameMax) errors.name = `Department name must be ${DEPARTMENT_LIMITS.nameMax} characters or fewer.`;
  if (form.description.trim().length > DEPARTMENT_LIMITS.descriptionMax) {
    errors.description = `Description must be ${DEPARTMENT_LIMITS.descriptionMax} characters or fewer.`;
  }
  const email = form.contactEmail.trim();
  if (email && !EMAIL_PATTERN.test(email)) errors.contactEmail = "Enter a valid contact email, for example name@nic.in.";
  const number = form.contactNumber.trim();
  if (number && !CONTACT_NUMBER_PATTERN.test(number)) errors.contactNumber = "Enter a valid office number (digits, spaces, + ( ) - only).";
  if (form.code !== undefined) {
    const code = form.code.trim().toUpperCase();
    if (code && !CODE_PATTERN.test(code)) errors.code = "Use 2–20 letters, numbers, hyphens or underscores.";
  }
  return errors;
}

export function formatDate(value) {
  if (!value) return "—";
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "—" : date.toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short" });
}
