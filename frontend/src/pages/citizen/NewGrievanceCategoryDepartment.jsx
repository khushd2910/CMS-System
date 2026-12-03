import { useEffect, useMemo, useRef, useState } from "react";
import { Navigate, useNavigate } from "react-router-dom";
import { Building2, Info, Lightbulb } from "lucide-react";
import Alert from "../../components/ui/Alert";
import Button from "../../components/ui/Button";
import FormErrorSummary from "../../components/ui/FormErrorSummary";
import WizardFrame, { DASHBOARD_PATH } from "../../components/grievance/WizardFrame";
import ConfirmDialog from "../../components/grievance/ConfirmDialog";
import { useAuth } from "../../context/AuthContext";
import { useGrievanceDraft } from "../../hooks/useGrievanceDraft";
import { citizenService } from "../../services/citizenService";
import {
  CATEGORIES,
  DEPARTMENT_REQUIRED,
  DESCRIPTION_MAX,
  DESCRIPTION_MIN,
  NATURE_OF_GRIEVANCE,
  OTHER_DETAILS_MAX,
  SUBCATEGORIES,
  TITLE_MAX,
} from "../../config/grievanceCategories";
import {
  incidentDateLimits,
  isOtherSelection,
  resolveDepartments,
  validateCategoryDepartment,
} from "../../utils/categoryDepartment";
import { STEP1_PATH } from "./NewGrievancePersonalDetails";

export const STEP2_PATH = "/citizen/grievances/new/category";
export const NEXT_STEP_PATH = "/citizen/grievances/new/location";
const DRAFT_KEY = "categoryDepartment";
const FIELD_ORDER = ["category", "subcategory", "departmentId", "natureOfGrievance", "otherDetails", "title", "incidentDate", "description"];

// Step 2 of 5: Category & Department (plus the title, description, incident date and nature of the grievance).
// Categories, subcategories and limits come from config/grievanceCategories.js. Departments are loaded from the
// backend (GET /api/departments?active=true). config/departmentMapping.js says which department codes normally
// handle a category; they are matched against those real records, and when nothing matches the citizen picks
// from the real list. The department is saved as a suggestion: an admin makes the final assignment.
export default function NewGrievanceCategoryDepartment() {
  const navigate = useNavigate();
  const { user } = useAuth();
  const { draft, saveStep, clearDraft } = useGrievanceDraft(user?.id);
  const saved = draft[DRAFT_KEY] || {};

  const [form, setForm] = useState({
    category: saved.category || "",
    subcategory: saved.subcategory || "",
    departmentId: saved.departmentId || "",
    natureOfGrievance: saved.natureOfGrievance || "",
    otherDetails: saved.otherDetails || "",
    title: saved.title || "",
    incidentDate: saved.incidentDate || "",
    description: saved.description || "",
  });
  const [departments, setDepartments] = useState([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
  const [reloadKey, setReloadKey] = useState(0);
  const [errors, setErrors] = useState({});
  const [confirmingCancel, setConfirmingCancel] = useState(false);
  const leavingRef = useRef(false); // true once the citizen cancelled, so the "Step 1 first" guard stays out of the way
  const refs = {
    category: useRef(null), subcategory: useRef(null), departmentId: useRef(null), natureOfGrievance: useRef(null),
    otherDetails: useRef(null), title: useRef(null), incidentDate: useRef(null), description: useRef(null),
  };

  useEffect(() => {
    let active = true;
    setLoading(true);
    setLoadError("");
    citizenService.departments()
      .then(({ departments: rows }) => {
        if (!active) return;
        setDepartments(rows.filter((item) => item.isActive !== false));
      })
      .catch((error) => {
        if (active) setLoadError(error.message || "Departments could not be loaded.");
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => { active = false; };
  }, [reloadKey]);

  const subcategories = SUBCATEGORIES[form.category] || [];
  const showOther = isOtherSelection(form.category, form.subcategory);
  const routing = useMemo(
    () => resolveDepartments(form.category, form.subcategory, departments),
    [form.category, form.subcategory, departments]
  );
  const departmentRequired = DEPARTMENT_REQUIRED && departments.length > 0;
  const selectedDepartment = departments.find((item) => item._id === form.departmentId);
  const dateLimits = incidentDateLimits();

  // Keep the chosen department in step with the category: one match is chosen for the citizen, and a saved or
  // chosen department that is no longer a valid option is cleared. Waits until the department list has loaded.
  useEffect(() => {
    if (loading) return;
    setForm((current) => {
      const stillValid = routing.candidates.some((item) => item._id === current.departmentId);
      if (routing.mode === "auto") {
        return current.departmentId === routing.candidates[0]._id ? current : { ...current, departmentId: routing.candidates[0]._id };
      }
      return stillValid || !current.departmentId ? current : { ...current, departmentId: "" };
    });
  }, [loading, routing]);

  // Step 1 must be done first (for example if someone opens this address directly).
  if (!draft.personalDetails && !leavingRef.current) return <Navigate to={STEP1_PATH} replace />;

  function change(event) {
    const { name, value } = event.target;
    setForm((current) => {
      const next = { ...current, [name]: value };
      // Changing the category clears answers that belonged to the old one.
      if (name === "category") {
        next.subcategory = "";
        next.departmentId = "";
      }
      if ((name === "category" || name === "subcategory") && !isOtherSelection(next.category, next.subcategory)) {
        next.otherDetails = "";
      }
      return next;
    });
    setErrors((current) => ({ ...current, [name]: "", ...(name === "category" ? { subcategory: "", departmentId: "" } : {}) }));
  }

  function currentValues() {
    return {
      title: form.title.trim(),
      category: form.category,
      subcategory: form.subcategory,
      departmentId: form.departmentId,
      departmentName: selectedDepartment?.name || "",
      departmentSource: selectedDepartment ? (routing.mode === "auto" ? "automatic" : "citizen") : "",
      natureOfGrievance: form.natureOfGrievance,
      otherDetails: showOther ? form.otherDetails.trim() : "",
      incidentDate: form.incidentDate,
      description: form.description.trim(),
    };
  }

  function handleSubmit(event) {
    event.preventDefault();
    const found = validateCategoryDepartment(form, { departments, candidates: routing.candidates });
    setErrors(found);
    const firstInvalid = FIELD_ORDER.find((field) => found[field]);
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
  const describedBy = (field, extra) => [errors[field] ? `gw-${field}-error` : null, extra].filter(Boolean).join(" ") || undefined;
  const fieldError = (field) => errors[field] && <p className="gw-error" id={`gw-${field}-error`} role="alert">{errors[field]}</p>;
  const counterClass = (length, max) => `gw-note gw-counter${length >= max ? " gw-counter--full" : ""}`;

  const noDepartments = !loading && departments.length === 0 && !loadError;

  return (
    <WizardFrame currentStep={2}>
      <div className="gw-card">
        <form className="gw-form" onSubmit={handleSubmit} noValidate aria-labelledby="gw-form-title">
          <h2 id="gw-form-title">Grievance Category and Department</h2>
          <FormErrorSummary errors={errors} />

          {loadError && (
            <div className="gw-load-error">
              <Alert title="Could not load departments">{loadError}</Alert>
              <Button type="button" variant="secondary" onClick={() => setReloadKey((key) => key + 1)}>Try again</Button>
            </div>
          )}

          <fieldset className="gw-section">
            <legend>Complaint Classification</legend>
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
                  disabled={subcategories.length === 0} aria-invalid={invalid("subcategory")} aria-describedby={describedBy("subcategory", "gw-subcategory-note")}>
                  <option value="">
                    {!form.category ? "Select a category first" : "Select a subcategory"}
                  </option>
                  {subcategories.map((item) => <option key={item} value={item}>{item}</option>)}
                </select>
                {fieldError("subcategory") || <p className="gw-note" id="gw-subcategory-note">Recommended: it helps route your grievance faster.</p>}
              </div>

              <div className="gw-field gw-field--wide">
                <label htmlFor="gw-departmentId">
                  Concerned Department {departmentRequired && <b aria-hidden="true">*</b>}
                </label>
                {routing.mode === "auto" && selectedDepartment ? (
                  <div className="gw-identified" id="gw-departmentId" ref={refs.departmentId} tabIndex={-1} aria-live="polite">
                    <Building2 size={18} aria-hidden="true" />
                    <div>
                      <p className="gw-identified__name">{selectedDepartment.name}</p>
                      <p className="gw-note">Identified automatically from your category{form.subcategory ? " and subcategory" : ""}.</p>
                    </div>
                  </div>
                ) : (
                  <>
                    <select id="gw-departmentId" name="departmentId" ref={refs.departmentId} value={form.departmentId} onChange={change}
                      disabled={loading || routing.candidates.length === 0} aria-required={departmentRequired || undefined}
                      aria-invalid={invalid("departmentId")} aria-describedby={describedBy("departmentId", "gw-department-note")}>
                      <option value="">
                        {loading ? "Loading departments…" : routing.candidates.length ? "Select a department" : "No departments available"}
                      </option>
                      {routing.candidates.map((department) => <option key={department._id} value={department._id}>{department.name}</option>)}
                    </select>
                    {fieldError("departmentId") || (
                      <p className="gw-note" id="gw-department-note">
                        {noDepartments
                          ? "No departments are available right now. You can continue; the portal staff will route your grievance."
                          : routing.mode === "choose"
                            ? "More than one department can handle this category. Choose the closest one."
                            : "We could not identify the department automatically, so please choose it from the list."}
                        {" "}Your choice is a suggestion; the portal staff will confirm the department that handles your grievance.
                      </p>
                    )}
                  </>
                )}
              </div>

              <div className="gw-field gw-field--wide">
                <label htmlFor="gw-natureOfGrievance">Nature of Grievance</label>
                <select id="gw-natureOfGrievance" name="natureOfGrievance" ref={refs.natureOfGrievance} value={form.natureOfGrievance} onChange={change}
                  aria-invalid={invalid("natureOfGrievance")} aria-describedby={describedBy("natureOfGrievance")}>
                  <option value="">Select the nature of your grievance</option>
                  {NATURE_OF_GRIEVANCE.map((item) => <option key={item} value={item}>{item}</option>)}
                </select>
                {fieldError("natureOfGrievance")}
              </div>

              {showOther && (
                <div className="gw-field gw-field--wide">
                  <label htmlFor="gw-otherDetails">Explain the Issue <b aria-hidden="true">*</b></label>
                  <textarea id="gw-otherDetails" name="otherDetails" ref={refs.otherDetails} rows={3} maxLength={OTHER_DETAILS_MAX}
                    value={form.otherDetails} onChange={change} placeholder="Tell us what kind of grievance this is"
                    aria-required="true" aria-invalid={invalid("otherDetails")} aria-describedby={describedBy("otherDetails")} />
                  {fieldError("otherDetails")}
                  <p className={counterClass(form.otherDetails.length, OTHER_DETAILS_MAX)}>{form.otherDetails.length}/{OTHER_DETAILS_MAX} characters</p>
                </div>
              )}
            </div>
          </fieldset>

          <fieldset className="gw-section">
            <legend>Complaint Information</legend>
            <div className="gw-grid">
              <div className="gw-field gw-field--wide">
                <label htmlFor="gw-title">Grievance Title <b aria-hidden="true">*</b></label>
                <input id="gw-title" name="title" type="text" ref={refs.title} value={form.title} onChange={change} maxLength={TITLE_MAX}
                  placeholder="e.g. Irregular Water Supply in Residential Area" autoComplete="off"
                  aria-required="true" aria-invalid={invalid("title")} aria-describedby={describedBy("title")} />
                {fieldError("title")}
                <p className={counterClass(form.title.length, TITLE_MAX)}>{form.title.length}/{TITLE_MAX} characters</p>
              </div>

              <div className="gw-field">
                <label htmlFor="gw-incidentDate">Date of Incident</label>
                <input id="gw-incidentDate" name="incidentDate" type="date" ref={refs.incidentDate} value={form.incidentDate} onChange={change}
                  min={dateLimits.min} max={dateLimits.max}
                  aria-invalid={invalid("incidentDate")} aria-describedby={describedBy("incidentDate", "gw-incidentDate-note")} />
                {fieldError("incidentDate") || <p className="gw-note" id="gw-incidentDate-note">When did the issue happen or start? Future dates are not allowed.</p>}
              </div>

              <div className="gw-field gw-field--wide">
                <label htmlFor="gw-description">Grievance Description <b aria-hidden="true">*</b></label>
                <textarea id="gw-description" name="description" ref={refs.description} rows={8} maxLength={DESCRIPTION_MAX}
                  value={form.description} onChange={change}
                  placeholder="Explain your problem in detail: what happened, where and since when it has been happening, who is affected, any application or reference number, and anything you have already done to resolve it."
                  aria-required="true" aria-invalid={invalid("description")} aria-describedby={describedBy("description", "gw-description-count")} />
                {fieldError("description")}
                <p className={counterClass(form.description.length, DESCRIPTION_MAX)} id="gw-description-count">
                  {form.description.length}/{DESCRIPTION_MAX} characters (minimum {DESCRIPTION_MIN})
                </p>
              </div>
            </div>
          </fieldset>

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
              <h3>Why this matters</h3>
              <p>Choosing the correct category and department sends your grievance to the right officials the first time, so it is reviewed and resolved sooner.</p>
            </div>
          </div>
          <div className="gw-aside__note gw-aside__note--tip">
            <Lightbulb size={20} aria-hidden="true" />
            <div>
              <h3>Tips</h3>
              <p>Pick the closest subcategory. Use a short, specific title. If nothing fits, choose &ldquo;Other&rdquo; and explain the issue.</p>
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
