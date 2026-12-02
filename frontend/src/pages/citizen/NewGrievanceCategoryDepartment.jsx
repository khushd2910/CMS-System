import { useEffect, useRef, useState } from "react";
import { Navigate, useNavigate } from "react-router-dom";
import { Info } from "lucide-react";
import Alert from "../../components/ui/Alert";
import Button from "../../components/ui/Button";
import WizardFrame, { DASHBOARD_PATH } from "../../components/grievance/WizardFrame";
import ConfirmDialog from "../../components/grievance/ConfirmDialog";
import { useAuth } from "../../context/AuthContext";
import { useGrievanceDraft } from "../../hooks/useGrievanceDraft";
import { citizenService } from "../../services/citizenService";
import {
  CATEGORIES,
  DEPARTMENT_REQUIRED,
  OTHER_CATEGORY,
  OTHER_DETAILS_MAX,
  OTHER_DETAILS_MIN,
  SUBCATEGORIES,
} from "../../config/grievanceCategories";
import { STEP1_PATH } from "./NewGrievancePersonalDetails";

export const STEP2_PATH = "/citizen/grievances/new/category";
export const NEXT_STEP_PATH = "/citizen/grievances/new/location";
const DRAFT_KEY = "categoryDepartment";

// Step 2 of 5: Category & Department.
// Categories come from config (they must match the backend list). Departments are loaded from the backend
// (GET /api/departments?active=true). The backend has no category-to-department mapping, so the citizen
// picks the department; it is saved as a suggestion and an admin makes the final assignment.
export default function NewGrievanceCategoryDepartment() {
  const navigate = useNavigate();
  const { user } = useAuth();
  const { draft, saveStep, clearDraft } = useGrievanceDraft(user?.id);
  const saved = draft[DRAFT_KEY] || {};

  const [form, setForm] = useState({
    category: saved.category || "",
    subcategory: saved.subcategory || "",
    otherDetails: saved.otherDetails || "",
    departmentId: saved.departmentId || "",
  });
  const [departments, setDepartments] = useState([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
  const [reloadKey, setReloadKey] = useState(0);
  const [errors, setErrors] = useState({});
  const [confirmingCancel, setConfirmingCancel] = useState(false);
  const leavingRef = useRef(false); // true once the citizen cancelled, so the "Step 1 first" guard stays out of the way
  const refs = { category: useRef(null), subcategory: useRef(null), otherDetails: useRef(null), departmentId: useRef(null) };

  useEffect(() => {
    let active = true;
    setLoading(true);
    setLoadError("");
    citizenService.departments()
      .then(({ departments: rows }) => {
        if (!active) return;
        const available = rows.filter((item) => item.isActive !== false);
        setDepartments(available);
        // A saved department that is no longer available must not stay selected.
        setForm((current) => (
          current.departmentId && !available.some((item) => item._id === current.departmentId)
            ? { ...current, departmentId: "" }
            : current
        ));
      })
      .catch((error) => {
        if (active) setLoadError(error.message || "Departments could not be loaded.");
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => { active = false; };
  }, [reloadKey]);

  // Step 1 must be done first (for example if someone opens this address directly).
  if (!draft.personalDetails && !leavingRef.current) return <Navigate to={STEP1_PATH} replace />;

  const subcategories = SUBCATEGORIES[form.category] || [];
  const isOther = form.category === OTHER_CATEGORY;
  const selectedDepartment = departments.find((item) => item._id === form.departmentId);
  const departmentRequired = DEPARTMENT_REQUIRED && departments.length > 0;

  function change(event) {
    const { name, value } = event.target;
    setForm((current) => {
      const next = { ...current, [name]: value };
      // Changing the category clears answers that belonged to the old one.
      if (name === "category") {
        next.subcategory = "";
        if (value !== OTHER_CATEGORY) next.otherDetails = "";
      }
      return next;
    });
    setErrors((current) => ({ ...current, [name]: "" }));
  }

  function validate() {
    const found = {};
    if (!form.category) found.category = "Select a grievance category.";
    else if (!CATEGORIES.includes(form.category)) found.category = "Select a category from the list.";
    if (form.subcategory && !subcategories.includes(form.subcategory)) found.subcategory = "Select a subcategory from the list.";
    if (isOther) {
      const length = form.otherDetails.trim().length;
      if (length < OTHER_DETAILS_MIN) found.otherDetails = `Briefly describe the category (at least ${OTHER_DETAILS_MIN} characters).`;
    }
    if (departmentRequired && !form.departmentId) found.departmentId = "Select the concerned department.";
    return found;
  }

  function currentValues() {
    return {
      category: form.category,
      subcategory: form.subcategory,
      otherDetails: isOther ? form.otherDetails.trim() : "",
      departmentId: form.departmentId,
      departmentName: selectedDepartment?.name || "",
    };
  }

  function handleSubmit(event) {
    event.preventDefault();
    const found = validate();
    setErrors(found);
    const firstInvalid = ["category", "subcategory", "otherDetails", "departmentId"].find((field) => found[field]);
    if (firstInvalid) {
      refs[firstInvalid].current?.focus();
      return;
    }
    saveStep(DRAFT_KEY, currentValues());
    navigate(NEXT_STEP_PATH);
  }

  // Going back keeps what was typed, without checking it: the person is not finished yet.
  function handlePrevious() {
    saveStep(DRAFT_KEY, currentValues());
    navigate(STEP1_PATH);
  }

  function confirmCancel() {
    leavingRef.current = true;
    clearDraft();
    navigate(DASHBOARD_PATH);
  }

  const invalid = (field) => (errors[field] ? "true" : undefined);
  const describedBy = (field) => (errors[field] ? `gw-${field}-error` : undefined);
  const fieldError = (field) => errors[field] && <p className="gw-error" id={`gw-${field}-error`} role="alert">{errors[field]}</p>;

  return (
    <WizardFrame currentStep={2}>
      <div className="gw-card">
        <form className="gw-form" onSubmit={handleSubmit} noValidate aria-labelledby="gw-form-title">
          <h2 id="gw-form-title">Grievance Category and Department</h2>

          {loadError && (
            <div className="gw-load-error">
              <Alert title="Could not load departments">{loadError}</Alert>
              <Button type="button" variant="secondary" onClick={() => setReloadKey((key) => key + 1)}>Try again</Button>
            </div>
          )}

          <div className="gw-grid">
            <div className="gw-field">
              <label htmlFor="gw-category">Grievance Category <b aria-hidden="true">*</b></label>
              <select id="gw-category" name="category" ref={refs.category} value={form.category} onChange={change}
                aria-required="true" aria-invalid={invalid("category")} aria-describedby={describedBy("category")}>
                <option value="">Select a category</option>
                {CATEGORIES.map((category) => <option key={category} value={category}>{category}</option>)}
              </select>
              {fieldError("category")}
            </div>

            <div className="gw-field">
              <label htmlFor="gw-subcategory">Grievance Subcategory</label>
              <select id="gw-subcategory" name="subcategory" ref={refs.subcategory} value={form.subcategory} onChange={change}
                disabled={subcategories.length === 0} aria-invalid={invalid("subcategory")} aria-describedby={describedBy("subcategory")}>
                <option value="">
                  {!form.category ? "Select a category first" : subcategories.length ? "Select a subcategory (optional)" : "Not applicable"}
                </option>
                {subcategories.map((item) => <option key={item} value={item}>{item}</option>)}
              </select>
              {fieldError("subcategory")}
            </div>

            <div className="gw-field gw-field--wide">
              <label htmlFor="gw-departmentId">
                Concerned Department {departmentRequired && <b aria-hidden="true">*</b>}
              </label>
              <select id="gw-departmentId" name="departmentId" ref={refs.departmentId} value={form.departmentId} onChange={change}
                disabled={loading || departments.length === 0} aria-required={departmentRequired || undefined}
                aria-invalid={invalid("departmentId")} aria-describedby={describedBy("departmentId") || "gw-department-note"}>
                <option value="">
                  {loading ? "Loading departments…" : departments.length ? "Select a department" : "No departments available"}
                </option>
                {departments.map((department) => <option key={department._id} value={department._id}>{department.name}</option>)}
              </select>
              {fieldError("departmentId") || (
                <p className="gw-note" id="gw-department-note">
                  Your choice is a suggestion. The portal staff will confirm the department that handles your grievance.
                </p>
              )}
            </div>

            {isOther && (
              <div className="gw-field gw-field--wide">
                <label htmlFor="gw-otherDetails">Other Category Details <b aria-hidden="true">*</b></label>
                <textarea id="gw-otherDetails" name="otherDetails" ref={refs.otherDetails} rows={3} maxLength={OTHER_DETAILS_MAX}
                  value={form.otherDetails} onChange={change} placeholder="Tell us what kind of grievance this is"
                  aria-required="true" aria-invalid={invalid("otherDetails")} aria-describedby={describedBy("otherDetails")} />
                {fieldError("otherDetails")}
                <p className="gw-note">{form.otherDetails.length}/{OTHER_DETAILS_MAX} characters</p>
              </div>
            )}
          </div>

          <div className="gw-actions">
            <Button type="button" variant="secondary" onClick={handlePrevious}>Previous</Button>
            <Button type="submit" disabled={loading}>Save &amp; Proceed</Button>
            <Button type="button" variant="secondary" onClick={() => setConfirmingCancel(true)}>Cancel</Button>
          </div>
        </form>

        <aside className="gw-aside" aria-label="Department information">
          <div className="gw-aside__note">
            <Info size={20} aria-hidden="true" />
            <div>
              <h3>Department Information</h3>
              <p>Your grievance will be forwarded to the concerned department for review and necessary action.</p>
            </div>
          </div>
          {selectedDepartment && (
            <div className="gw-department" aria-live="polite">
              <p className="gw-department__name">{selectedDepartment.name}</p>
              {selectedDepartment.description && <p>{selectedDepartment.description}</p>}
              {selectedDepartment.contactEmail && <p>Email: {selectedDepartment.contactEmail}</p>}
              {selectedDepartment.contactNumber && <p>Phone: {selectedDepartment.contactNumber}</p>}
            </div>
          )}
        </aside>
      </div>

      <ConfirmDialog
        open={confirmingCancel}
        title="Cancel this grievance?"
        message="The information you entered will be discarded and you will return to your dashboard."
        confirmLabel="Yes, cancel"
        cancelLabel="No, continue"
        onConfirm={confirmCancel}
        onCancel={() => setConfirmingCancel(false)}
      />
    </WizardFrame>
  );
}
