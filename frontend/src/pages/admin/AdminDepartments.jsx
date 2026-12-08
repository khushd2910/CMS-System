import { useCallback, useEffect, useId, useRef, useState } from "react";
import { Building2, CirclePlus, Download, Eye, Pencil, RotateCcw, Search } from "lucide-react";
import Alert from "../../components/ui/Alert";
import Button from "../../components/ui/Button";
import TextField from "../../components/ui/TextField";
import ConfirmDialog from "../../components/grievance/ConfirmDialog";
import { adminService } from "../../services/adminService";
import {
  DEPARTMENT_LIMITS,
  EMPTY_DEPARTMENT_FORM,
  departmentToForm,
  formatDate,
  validateDepartmentForm,
} from "../../utils/departmentForm";

const PAGE_SIZE = 10;
const idOf = (department) => department.id || department._id;
const isActive = (department) => department.isActive !== false;

function StatusBadge({ department }) {
  return (
    <span className={`admin-status ${isActive(department) ? "" : "admin-status--inactive"}`}>
      {isActive(department) ? "Active" : "Deactivated"}
    </span>
  );
}

// Department head = the manager account(s) already linked to the department (User.departmentId).
// The system has no separate "head" field, so nothing is typed in here and nothing is invented.
function headLabel(department) {
  return department.head || "Not assigned";
}

// The four inputs shared by the Register form and the Edit box. `prefix` keeps element ids unique when both are on screen.
function DepartmentFields({ prefix, form, errors, disabled, onChange, headText }) {
  const descriptionId = `${prefix}-description`;
  return (
    <>
      <TextField id={`${prefix}-name`} name="name" label="Department Name" required maxLength={DEPARTMENT_LIMITS.nameMax}
        placeholder="Enter department name" value={form.name} onChange={onChange} readOnly={disabled} error={errors.name} />
      <label className="admin-textarea-field" htmlFor={descriptionId}>
        <span>Description</span>
        <textarea id={descriptionId} name="description" rows={3} maxLength={DEPARTMENT_LIMITS.descriptionMax}
          placeholder="Enter description..." value={form.description} onChange={onChange} readOnly={disabled}
          aria-invalid={errors.description ? "true" : undefined} aria-describedby={errors.description ? `${descriptionId}-error` : undefined} />
        {errors.description && <span className="field__error" id={`${descriptionId}-error`} role="alert">{errors.description}</span>}
      </label>
      <fieldset className="dept-contact">
        <legend>Contact Details</legend>
        <TextField id={`${prefix}-email`} name="contactEmail" label="Contact email" type="email" placeholder="e.g. health@nic.in"
          value={form.contactEmail} onChange={onChange} readOnly={disabled} error={errors.contactEmail} />
        <TextField id={`${prefix}-number`} name="contactNumber" label="Office contact number" type="tel" autoComplete="work tel"
          placeholder="e.g. 079 2325 0000" value={form.contactNumber} onChange={onChange} readOnly={disabled} error={errors.contactNumber} />
      </fieldset>
      <TextField id={`${prefix}-head`} label="Department Head" value={headText} readOnly disabled
        hint="Shown from the manager assigned to this department. Assign or change managers on the Department Managers page." />
    </>
  );
}

function DetailRow({ label, children }) {
  return (
    <div className="dept-detail__row">
      <dt>{label}</dt>
      <dd>{children}</dd>
    </div>
  );
}

// Read-only details box (native <dialog>: focus stays inside and Esc closes it).
function ViewDialog({ open, department, loading, error, onClose }) {
  const ref = useRef(null);
  const titleId = useId();
  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (open && !dialog.open) dialog.showModal();
    if (!open && dialog.open) dialog.close();
  }, [open]);
  return (
    <dialog ref={ref} className="confirm-dialog dept-dialog" aria-labelledby={titleId}
      onCancel={(event) => { event.preventDefault(); onClose(); }}>
      <h2 id={titleId}>Department details</h2>
      {loading && <p className="admin-empty">Loading department…</p>}
      {error && <p className="confirm-dialog__error" role="alert">{error}</p>}
      {department && !loading && (
        <dl className="dept-detail">
          <DetailRow label="Department ID">{department.code || "—"}</DetailRow>
          <DetailRow label="Department Name">{department.name}</DetailRow>
          <DetailRow label="Description">{department.description || "—"}</DetailRow>
          <DetailRow label="Department Head">
            {department.head || "Not assigned"}
            {department.managerCount > 0 && <span className="admin-table__sub">{department.managerCount} manager account{department.managerCount === 1 ? "" : "s"} linked</span>}
          </DetailRow>
          <DetailRow label="Contact Information">
            {department.contactEmail || department.contactNumber
              ? [department.contactEmail, department.contactNumber].filter(Boolean).map((item) => <span key={item} className="dept-detail__line">{item}</span>)
              : "—"}
          </DetailRow>
          <DetailRow label="Status"><StatusBadge department={department} /></DetailRow>
          <DetailRow label="Total Grievances">{department.grievanceCount ?? 0}</DetailRow>
          <DetailRow label="Created">{formatDate(department.createdAt)}</DetailRow>
          <DetailRow label="Last updated">{formatDate(department.updatedAt)}</DetailRow>
        </dl>
      )}
      <div className="confirm-dialog__actions">
        <Button type="button" variant="secondary" onClick={onClose}>Close</Button>
      </div>
    </dialog>
  );
}

export default function AdminDepartments() {
  const [departments, setDepartments] = useState([]);
  const [summary, setSummary] = useState(null);
  const [pagination, setPagination] = useState(null);
  const [page, setPage] = useState(1);
  const [searchText, setSearchText] = useState("");
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("");
  const [loading, setLoading] = useState(true);
  const [listError, setListError] = useState("");
  const [notice, setNotice] = useState("");
  const [exporting, setExporting] = useState(false);

  // Register form
  const [form, setForm] = useState(EMPTY_DEPARTMENT_FORM);
  const [codeText, setCodeText] = useState("");
  const [formErrors, setFormErrors] = useState({});
  const [formError, setFormError] = useState("");
  const [saving, setSaving] = useState(false);
  const savingRef = useRef(false); // blocks a second submit even before React re-renders

  // Edit box
  const [editing, setEditing] = useState(null); // the full department being edited
  const [editLoadingId, setEditLoadingId] = useState("");
  const [editForm, setEditForm] = useState(EMPTY_DEPARTMENT_FORM);
  const [editErrors, setEditErrors] = useState({});
  const [editError, setEditError] = useState("");
  const [editSaving, setEditSaving] = useState(false);
  const [confirmingDeactivation, setConfirmingDeactivation] = useState(false);
  const editDialogRef = useRef(null);
  const editTitleId = useId();

  // View box
  const [viewing, setViewing] = useState({ open: false, department: null, loading: false, error: "" });

  const loadDepartments = useCallback(async () => {
    setLoading(true);
    try {
      const result = await adminService.departments({
        page, limit: PAGE_SIZE, search, active: statusFilter,
      });
      setDepartments(result.departments);
      setSummary(result.summary || null);
      setPagination(result.pagination || null);
      setListError("");
    } catch (error) {
      setListError(error.message || "Could not load departments.");
    } finally {
      setLoading(false);
    }
  }, [page, search, statusFilter]);

  useEffect(() => { loadDepartments(); }, [loadDepartments]);

  // Search runs shortly after typing stops, always from page 1.
  useEffect(() => {
    const next = searchText.trim();
    if (next === search) return undefined;
    const timer = setTimeout(() => {
      setSearch(next);
      setPage(1);
    }, 300);
    return () => clearTimeout(timer);
  }, [searchText, search]);

  // The edit box opens when a department has been loaded into it.
  useEffect(() => {
    const dialog = editDialogRef.current;
    if (!dialog) return;
    if (editing && !dialog.open) dialog.showModal();
    if (!editing && dialog.open) dialog.close();
  }, [editing]);

  const total = pagination?.total ?? 0;
  const totalPages = Math.max(1, pagination?.totalPages || 1);
  const firstShown = total === 0 ? 0 : (page - 1) * PAGE_SIZE + 1;
  const lastShown = Math.min(page * PAGE_SIZE, total);

  /* ---------- Register ---------- */
  function updateField(event) {
    const { name, value } = event.target;
    setForm((current) => ({ ...current, [name]: value }));
    setFormErrors((current) => ({ ...current, [name]: undefined }));
    setFormError("");
    setNotice("");
  }

  function resetForm() {
    setForm(EMPTY_DEPARTMENT_FORM);
    setCodeText("");
    setFormErrors({});
    setFormError("");
  }

  async function exportCsv() {
    setExporting(true);
    try {
      const { blob, rowCount } = await adminService.downloadListCsv("departments");
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = "departments.csv";
      document.body.appendChild(link);
      link.click();
      link.remove();
      URL.revokeObjectURL(url);
      setNotice(`Exported ${rowCount} department record(s).`);
    } catch (error) {
      setListError(error.message || "Could not export departments.");
    } finally {
      setExporting(false);
    }
  }

  async function handleRegister(event) {
    event.preventDefault();
    if (savingRef.current) return;
    const errors = validateDepartmentForm({ ...form, code: codeText });
    setFormErrors(errors);
    if (Object.keys(errors).length) {
      setFormError("Please correct the highlighted fields.");
      document.getElementById("register-department-name")?.focus();
      return;
    }
    savingRef.current = true;
    setSaving(true);
    setFormError("");
    setNotice("");
    try {
      const payload = {
        name: form.name.trim(),
        description: form.description.trim(),
        contactEmail: form.contactEmail.trim(),
        contactNumber: form.contactNumber.trim(),
        isActive: true,
      };
      if (codeText.trim()) payload.code = codeText.trim();
      const result = await adminService.createDepartment(payload);
      resetForm();
      setNotice(`Department registered as ${result.department?.code || "a new department"} – ${result.department?.name || payload.name}.`);
      // Narrow to the exact new name so sorted paginated lists cannot bury it after creation.
      const createdName = result.department?.name || payload.name;
      setSearchText(createdName);
      setSearch(createdName);
      setStatusFilter("");
      setPage(1);
      const createdList = await adminService.departments({ page: 1, limit: PAGE_SIZE, search: createdName });
      setDepartments(createdList.departments);
      setSummary(createdList.summary || null);
      setPagination(createdList.pagination || null);
    } catch (error) {
      setFormError(error.message || "Could not register the department.");
    } finally {
      savingRef.current = false;
      setSaving(false);
    }
  }

  /* ---------- View ---------- */
  async function openView(department) {
    setViewing({ open: true, department, loading: true, error: "" });
    try {
      const result = await adminService.department(idOf(department));
      setViewing({ open: true, department: result.department, loading: false, error: "" });
    } catch (error) {
      setViewing({ open: true, department, loading: false, error: error.message || "Could not load the latest details." });
    }
  }

  /* ---------- Edit ---------- */
  async function openEdit(department) {
    if (editLoadingId) return;
    setEditLoadingId(idOf(department));
    setNotice("");
    try {
      // Always load the current record so nothing is edited from a stale row.
      const result = await adminService.department(idOf(department));
      setEditing(result.department);
      setEditForm(departmentToForm(result.department));
      setEditErrors({});
      setEditError("");
    } catch (error) {
      setListError(error.message || "Could not load the department for editing.");
    } finally {
      setEditLoadingId("");
    }
  }

  function closeEdit() {
    if (editSaving) return;
    setEditing(null);
    setConfirmingDeactivation(false);
  }

  function updateEditField(event) {
    const { name, value } = event.target;
    setEditForm((current) => ({ ...current, [name]: name === "isActive" ? value === "active" : value }));
    setEditErrors((current) => ({ ...current, [name]: undefined }));
    setEditError("");
  }

  async function saveEdit() {
    if (editSaving || !editing) return;
    setEditSaving(true);
    setEditError("");
    try {
      await adminService.updateDepartment(idOf(editing), {
        name: editForm.name.trim(),
        description: editForm.description.trim(),
        contactEmail: editForm.contactEmail.trim(),
        contactNumber: editForm.contactNumber.trim(),
        isActive: editForm.isActive,
      });
      const wasActive = isActive(editing);
      const name = editForm.name.trim();
      setConfirmingDeactivation(false);
      setEditing(null);
      setNotice(
        wasActive && !editForm.isActive ? `${name} deactivated.`
          : !wasActive && editForm.isActive ? `${name} reactivated.`
            : `${name} updated.`
      );
      await loadDepartments();
    } catch (error) {
      setConfirmingDeactivation(false);
      setEditError(error.message || "Could not save the department.");
    } finally {
      setEditSaving(false);
    }
  }

  function handleEditSubmit(event) {
    event.preventDefault();
    if (editSaving) return;
    const errors = validateDepartmentForm(editForm);
    setEditErrors(errors);
    if (Object.keys(errors).length) {
      setEditError("Please correct the highlighted fields.");
      return;
    }
    // Deactivating needs an explicit confirmation that explains what stays as it is.
    if (isActive(editing) && !editForm.isActive) {
      setConfirmingDeactivation(true);
      return;
    }
    saveEdit();
  }

  const managers = editing?.managerCount ?? 0;
  const grievances = editing?.grievanceCount ?? 0;

  return (
    <section className="admin-module" aria-labelledby="department-management-title">
      <header className="admin-module__header">
        <div>
          <p className="admin-eyebrow">Organization setup</p>
          <h1 className="admin-module__title" id="department-management-title">Department Management</h1>
          <p className="admin-module__subtitle">Register departments, keep their contact details up to date and control whether they are active.</p>
        </div>
        <Button type="button" variant="secondary" onClick={loadDepartments} disabled={loading}>
          <RotateCcw size={16} aria-hidden="true" /> Refresh
        </Button>
        <Button type="button" variant="secondary" onClick={exportCsv} loading={exporting} loadingText="Exporting…">
          <Download size={16} aria-hidden="true" /> Export CSV
        </Button>
      </header>

      {notice && <p className="admin-notice" role="status">{notice}</p>}

      <div className="dept-container">
      <div className="dept-layout">
        <div className="dept-main">
          <section className="admin-panel dept-summary" aria-labelledby="department-summary-title">
            <span className="dept-summary__icon"><Building2 size={30} aria-hidden="true" /></span>
            <div>
              <h2 id="department-summary-title">Department Summary</h2>
              <div className="dept-summary__count" aria-live="polite">
                <strong>{summary ? summary.totalDepartments : "—"}</strong>
                <span>Total Departments</span>
              </div>
              {summary && (
                <p className="dept-summary__split">{summary.activeDepartments} active · {summary.inactiveDepartments} deactivated</p>
              )}
            </div>
          </section>

          <section className="admin-panel" aria-labelledby="departments-list-title">
            <div className="admin-list-toolbar admin-list-toolbar--wrap">
              <h2 id="departments-list-title">Department Management</h2>
              <div className="admin-list-filters">
                <label className="admin-search">
                  <Search size={17} aria-hidden="true" />
                  <span className="visually-hidden">Search departments</span>
                  <input value={searchText} onChange={(event) => setSearchText(event.target.value)} placeholder="Search by name, ID or email" />
                </label>
                <label>
                  <span className="visually-hidden">Filter by status</span>
                  <select className="field__input admin-filter" value={statusFilter}
                    onChange={(event) => { setStatusFilter(event.target.value); setPage(1); }}>
                    <option value="">All statuses</option>
                    <option value="true">Active</option>
                    <option value="false">Deactivated</option>
                  </select>
                </label>
              </div>
            </div>

            {listError && (
              <div className="dept-error">
                <Alert title="Department management">{listError}</Alert>
                <Button type="button" variant="secondary" onClick={loadDepartments} disabled={loading}>Try again</Button>
              </div>
            )}

            {loading && departments.length === 0 ? (
              <p className="admin-empty" role="status">Loading departments…</p>
            ) : !listError && departments.length === 0 ? (
              <p className="admin-empty">
                {search || statusFilter ? "No departments match these filters." : "No departments have been registered yet. Use the form to add the first one."}
              </p>
            ) : departments.length > 0 && (
              <>
                <div className="admin-table-wrap" aria-busy={loading}>
                  <table className="admin-table dept-table">
                    <thead>
                      <tr>
                        <th scope="col">Department ID</th>
                        <th scope="col">Department Name</th>
                        <th scope="col">Department Head</th>
                        <th scope="col">Contact Information</th>
                        <th scope="col">Total Grievances</th>
                        <th scope="col">Status</th>
                        <th scope="col">Action</th>
                      </tr>
                    </thead>
                    <tbody>
                      {departments.map((department) => {
                        const id = idOf(department);
                        return (
                          <tr key={id}>
                            <td className="dept-table__id">{department.code || "—"}</td>
                            <td><strong>{department.name}</strong></td>
                            <td>{department.head ? department.head : <span className="admin-table__sub">Not assigned</span>}</td>
                            <td>
                              {department.contactEmail || department.contactNumber ? (
                                <>
                                  {department.contactEmail && <span className="dept-table__line">{department.contactEmail}</span>}
                                  {department.contactNumber && <span className="dept-table__line">{department.contactNumber}</span>}
                                </>
                              ) : <span className="admin-table__sub">—</span>}
                            </td>
                            <td>{department.grievanceCount ?? 0}</td>
                            <td><StatusBadge department={department} /></td>
                            <td>
                              <div className="admin-row-actions dept-actions">
                                <button type="button" className="admin-text-button" onClick={() => openEdit(department)}
                                  disabled={Boolean(editLoadingId)} aria-label={`Edit ${department.name}`}>
                                  <Pencil size={14} aria-hidden="true" /> {editLoadingId === id ? "Loading…" : "Edit"}
                                </button>
                                <button type="button" className="admin-text-button" onClick={() => openView(department)} aria-label={`View ${department.name}`}>
                                  <Eye size={14} aria-hidden="true" /> View
                                </button>
                              </div>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
                <div className="admin-pagination">
                  <span>Showing {firstShown}–{lastShown} of {total} department{total === 1 ? "" : "s"}</span>
                  <div className="admin-pagination__controls">
                    <Button type="button" variant="secondary" disabled={page <= 1 || loading} onClick={() => setPage((value) => value - 1)}>Previous</Button>
                    <span>Page {page} of {totalPages}</span>
                    <Button type="button" variant="secondary" disabled={page >= totalPages || loading} onClick={() => setPage((value) => value + 1)}>Next</Button>
                  </div>
                </div>
              </>
            )}
          </section>
        </div>

        <form className="admin-panel admin-management-form dept-register" onSubmit={handleRegister} noValidate>
          <h2>Register New Department</h2>
          {formError && <Alert title="Could not register">{formError}</Alert>}
          <DepartmentFields prefix="register-department" form={form} errors={formErrors} disabled={saving}
            onChange={updateField} headText="Assigned after registration" />
          <TextField id="register-department-code" name="code" label="Department ID (optional)" maxLength={20}
            hint="Leave blank to generate the next ID automatically (for example DPT-005)."
            value={codeText} onChange={(event) => { setCodeText(event.target.value); setFormErrors((c) => ({ ...c, code: undefined })); }}
            readOnly={saving} error={formErrors.code} />
          <div className="admin-form-actions">
            <Button type="submit" loading={saving} loadingText="Registering…">
              <CirclePlus size={17} aria-hidden="true" /> Register Department
            </Button>
          </div>
        </form>
      </div>
      </div>

      {/* Edit box */}
      <dialog ref={editDialogRef} className="confirm-dialog dept-dialog" aria-labelledby={editTitleId}
        onCancel={(event) => { event.preventDefault(); if (!confirmingDeactivation) closeEdit(); }}>
        {editing && (
          <form className="admin-management-form" onSubmit={handleEditSubmit} noValidate>
            <h2 id={editTitleId}>Edit department</h2>
            <p className="dept-dialog__id">Department ID: <strong>{editing.code || "—"}</strong> (cannot be changed)</p>
            {editError && <Alert title="Could not save">{editError}</Alert>}
            <DepartmentFields prefix="edit-department" form={editForm} errors={editErrors} disabled={editSaving}
              onChange={updateEditField} headText={headLabel(editing)} />
            <label className="field">
              <span className="field__label">Status</span>
              <select className="field__input" name="isActive" value={editForm.isActive ? "active" : "deactivated"}
                onChange={updateEditField} disabled={editSaving}>
                <option value="active">Active</option>
                <option value="deactivated">Deactivated</option>
              </select>
            </label>
            <div className="confirm-dialog__actions">
              <Button type="submit" loading={editSaving && !confirmingDeactivation} loadingText="Saving…">Save changes</Button>
              <Button type="button" variant="secondary" disabled={editSaving} onClick={closeEdit}>Cancel</Button>
            </div>
          </form>
        )}
      </dialog>

      <ConfirmDialog
        open={confirmingDeactivation}
        title={`Deactivate ${editing?.name || "this department"}?`}
        message={`It has ${managers} manager${managers === 1 ? "" : "s"} and ${grievances} grievance${grievances === 1 ? "" : "s"}. Nothing is deleted.`}
        confirmLabel="Deactivate" busyLabel="Deactivating…" cancelLabel="Keep active"
        busy={editSaving} onConfirm={saveEdit} onCancel={() => setConfirmingDeactivation(false)}>
        <ul className="dept-confirm-list">
          <li>No new grievances can be assigned to it, and no new managers can be added to it.</li>
          <li>Its managers keep their accounts and can still work on grievances already assigned to it.</li>
          <li>Existing grievances and history are kept. You can reactivate the department at any time.</li>
          <li>To stop a manager from signing in, deactivate their account on the Department Managers page.</li>
        </ul>
      </ConfirmDialog>

      <ViewDialog open={viewing.open} department={viewing.department} loading={viewing.loading} error={viewing.error}
        onClose={() => setViewing((current) => ({ ...current, open: false }))} />
    </section>
  );
}
