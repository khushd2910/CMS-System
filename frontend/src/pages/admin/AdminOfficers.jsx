import { useCallback, useEffect, useId, useMemo, useRef, useState } from "react";
import { CheckCircle2, Download, Eye, Pencil, RotateCcw, Search, UserMinus, UserPlus, Users } from "lucide-react";
import Alert from "../../components/ui/Alert";
import Button from "../../components/ui/Button";
import TextField from "../../components/ui/TextField";
import ConfirmDialog from "../../components/grievance/ConfirmDialog";
import { adminService } from "../../services/adminService";
import {
  EMPTY_OFFICER_FORM,
  OFFICER_LIMITS,
  formatDateTime,
  officerToForm,
  statusLabel,
  validateOfficerForm,
} from "../../utils/officerForm";

const PAGE_SIZE = 10;
const idOf = (officer) => officer.id || officer._id;
const departmentIdOf = (officer) => String(officer.departmentId?._id || officer.departmentId || "");

const ASSIGNMENT_MESSAGE = "Current grievance assignments are managed by the department manager.";

function StatusBadge({ status }) {
  return (
    <span className={`admin-status ${status === "inactive" ? "admin-status--inactive" : ""}`}>{statusLabel(status)}</span>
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

function AssignmentCount({ officer }) {
  const count = Number(officer?.activeAssignmentCount || 0);
  return <span className="off-not-enabled" title={ASSIGNMENT_MESSAGE}>{count} active</span>;
}

// Native <dialog> helper: opens / closes with the `open` flag (focus stays inside, Esc closes).
function useDialog(open) {
  const ref = useRef(null);
  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (open && !dialog.open) dialog.showModal();
    if (!open && dialog.open) dialog.close();
  }, [open]);
  return ref;
}

function ViewDialog({ open, officer, loading, error, onClose }) {
  const ref = useDialog(open);
  const titleId = useId();
  return (
    <dialog ref={ref} className="confirm-dialog dept-dialog" aria-labelledby={titleId}
      onCancel={(event) => { event.preventDefault(); onClose(); }}>
      <h2 id={titleId}>Officer details</h2>
      {loading && <p className="admin-empty">Loading officer…</p>}
      {error && <p className="confirm-dialog__error" role="alert">{error}</p>}
      {officer && !loading && (
        <dl className="dept-detail">
          <DetailRow label="Officer ID">{officer.officerId}</DetailRow>
          <DetailRow label="Name">{officer.name}</DetailRow>
          <DetailRow label="Email">{officer.email}</DetailRow>
          <DetailRow label="Contact number">{officer.contactNumber || "—"}</DetailRow>
          <DetailRow label="Department">
            {officer.departmentId?.name || "—"}
            {officer.departmentId?.isActive === false && <span className="admin-table__sub">Department is inactive</span>}
          </DetailRow>
          <DetailRow label="Designation">{officer.designation}</DetailRow>
          <DetailRow label="Status"><StatusBadge status={officer.status} /></DetailRow>
          <DetailRow label="Assigned grievances">{officer.activeAssignmentCount || 0} active</DetailRow>
          <DetailRow label="Created">{formatDateTime(officer.createdAt)}</DetailRow>
          <DetailRow label="Last updated">{formatDateTime(officer.updatedAt)}</DetailRow>
        </dl>
      )}
      <div className="confirm-dialog__actions">
        <Button type="button" variant="secondary" onClick={onClose}>Close</Button>
      </div>
    </dialog>
  );
}

// Add and Edit share one box. `officer` is null for Add. Remounted (key) for every opening so the form starts fresh.
function OfficerFormDialog({ open, officer, departments, onClose, onSaved }) {
  const ref = useDialog(open);
  const titleId = useId();
  const editing = Boolean(officer);
  const [form, setForm] = useState(() => (officer ? officerToForm(officer) : EMPTY_OFFICER_FORM));
  const [errors, setErrors] = useState({});
  const [formError, setFormError] = useState("");
  const [saving, setSaving] = useState(false);
  const [confirmingStatus, setConfirmingStatus] = useState(false);

  const currentDepartmentId = officer ? departmentIdOf(officer) : "";
  // New choices are active departments only. The officer's current department stays listed even if it was deactivated.
  const departmentOptions = useMemo(
    () => departments.filter((department) => department.isActive !== false || String(department._id) === currentDepartmentId),
    [departments, currentDepartmentId]
  );
  const statusChanged = editing && form.status !== officer.status;

  function updateField(event) {
    const { name, value } = event.target;
    setForm((current) => ({ ...current, [name]: value }));
    setErrors((current) => ({ ...current, [name]: undefined }));
    setFormError("");
  }

  async function save() {
    setSaving(true);
    setFormError("");
    const payload = {
      name: form.name.trim(),
      email: form.email.trim(),
      contactNumber: form.contactNumber.trim(),
      designation: form.designation.trim(),
      departmentId: form.departmentId,
      status: form.status,
    };
    try {
      const result = editing
        ? await adminService.updateOfficer(idOf(officer), payload)
        : await adminService.createOfficer(payload);
      setConfirmingStatus(false);
      onSaved(result.officer, editing);
    } catch (error) {
      setConfirmingStatus(false);
      if (error.serverCode === "EMAIL_EXISTS") setErrors({ email: error.message });
      else setFormError(error.message || "Could not save the officer.");
    } finally {
      setSaving(false);
    }
  }

  function handleSubmit(event) {
    event.preventDefault();
    if (saving) return;
    const found = validateOfficerForm(form);
    setErrors(found);
    if (Object.keys(found).length > 0) {
      setFormError("");
      return;
    }
    if (statusChanged) setConfirmingStatus(true);
    else save();
  }

  const deactivating = form.status === "inactive";
  return (
    <>
      <dialog ref={ref} className="confirm-dialog dept-dialog" aria-labelledby={titleId}
        onCancel={(event) => { event.preventDefault(); if (!saving && !confirmingStatus) onClose(); }}>
        <form className="admin-management-form" onSubmit={handleSubmit} noValidate>
          <h2 id={titleId}>{editing ? "Edit officer" : "Add new officer"}</h2>
          {editing && <p className="dept-dialog__id">Officer ID: <strong>{officer.officerId}</strong> (cannot be changed)</p>}
          {formError && <Alert title="Could not save">{formError}</Alert>}
          <div className="off-dialog-fields">
            <TextField id="officer-name" name="name" label="Full name" required maxLength={OFFICER_LIMITS.nameMax}
              value={form.name} onChange={updateField} readOnly={saving} error={errors.name} />
            <TextField id="officer-email" name="email" label="Email address" type="email" required autoComplete="off"
              maxLength={OFFICER_LIMITS.emailMax} value={form.email} onChange={updateField} readOnly={saving} error={errors.email} />
            <TextField id="officer-contact" name="contactNumber" label="Contact number" type="tel" autoComplete="off"
              placeholder="e.g. +91 98765 43210" value={form.contactNumber} onChange={updateField} readOnly={saving} error={errors.contactNumber} />
            <label className="field" htmlFor="officer-department">
              <span className="field__label">Department <span className="field__required" aria-hidden="true">*</span></span>
              <select id="officer-department" className="field__input" name="departmentId" value={form.departmentId}
                onChange={updateField} disabled={saving} aria-invalid={errors.departmentId ? "true" : undefined}>
                <option value="">Select an active department</option>
                {departmentOptions.map((department) => (
                  <option key={department._id} value={department._id}>
                    {department.name}{department.isActive === false ? " (inactive)" : ""}
                  </option>
                ))}
              </select>
              {errors.departmentId && <span className="field__error" role="alert">{errors.departmentId}</span>}
            </label>
            <TextField id="officer-designation" name="designation" label="Designation" required maxLength={OFFICER_LIMITS.designationMax}
              placeholder="e.g. Deputy Director" value={form.designation} onChange={updateField} readOnly={saving} error={errors.designation} />
            <label className="field" htmlFor="officer-status">
              <span className="field__label">Status</span>
              <select id="officer-status" className="field__input" name="status" value={form.status} onChange={updateField} disabled={saving}>
                <option value="active">Active</option>
                <option value="inactive">Inactive</option>
              </select>
            </label>
          </div>
          <div className="confirm-dialog__actions">
            <Button type="submit" loading={saving && !confirmingStatus} loadingText="Saving…">
              {editing ? "Save changes" : "Add officer"}
            </Button>
            <Button type="button" variant="secondary" disabled={saving} onClick={onClose}>Cancel</Button>
          </div>
        </form>
      </dialog>

      <ConfirmDialog
        open={confirmingStatus}
        title={`${deactivating ? "Deactivate" : "Activate"} ${officer?.name || "this officer"}?`}
        message={deactivating
          ? "The officer record is kept and can be activated again at any time."
          : "The officer will be shown as active again."}
        confirmLabel={deactivating ? "Deactivate" : "Activate"} busyLabel={deactivating ? "Deactivating…" : "Activating…"}
        cancelLabel="Go back" busy={saving} onConfirm={save} onCancel={() => setConfirmingStatus(false)}>
        <ul className="dept-confirm-list">
          <li>Nothing is deleted. Grievances, departments and managers are not changed.</li>
          <li>Officers are staff records only, so this does not affect anyone&apos;s sign-in.</li>
        </ul>
      </ConfirmDialog>
    </>
  );
}

export default function AdminOfficers() {
  const [officers, setOfficers] = useState([]);
  const [summary, setSummary] = useState(null);
  const [pagination, setPagination] = useState(null);
  const [departments, setDepartments] = useState([]);
  const [loading, setLoading] = useState(true);
  const [listError, setListError] = useState("");
  const [notice, setNotice] = useState("");

  const [searchText, setSearchText] = useState("");
  const [search, setSearch] = useState("");
  const [departmentFilter, setDepartmentFilter] = useState("");
  const [statusFilter, setStatusFilter] = useState("");
  const [page, setPage] = useState(1);

  const [formState, setFormState] = useState({ open: false, officer: null, key: 0 });
  const [viewing, setViewing] = useState({ open: false, officer: null, loading: false, error: "" });
  const [busyId, setBusyId] = useState("");
  const [exporting, setExporting] = useState(false);

  const loadOfficers = useCallback(async () => {
    setLoading(true);
    try {
      const result = await adminService.officers({
        page, limit: PAGE_SIZE, search, departmentId: departmentFilter, status: statusFilter,
      });
      setOfficers(result.officers);
      setSummary(result.summary || null);
      setPagination(result.pagination || null);
      setListError("");
      // A page that no longer exists (for example after filtering) goes back to the last real one.
      if (result.pagination && result.pagination.totalPages > 0 && page > result.pagination.totalPages) {
        setPage(result.pagination.totalPages);
      }
    } catch (error) {
      setListError(error.message || "Could not load officers.");
    } finally {
      setLoading(false);
    }
  }, [page, search, departmentFilter, statusFilter]);

  useEffect(() => { loadOfficers(); }, [loadOfficers]);

  // Departments for the filter and the form come from the existing department API (real records).
  useEffect(() => {
    let cancelled = false;
    adminService.allDepartments()
      .then((result) => { if (!cancelled) setDepartments(result); })
      .catch(() => { if (!cancelled) setListError((current) => current || "Could not load departments."); });
    return () => { cancelled = true; };
  }, []);

  // Search runs shortly after typing stops, always from page 1.
  useEffect(() => {
    const next = searchText.trim();
    if (next === search) return undefined;
    const timer = setTimeout(() => { setSearch(next); setPage(1); }, 300);
    return () => clearTimeout(timer);
  }, [searchText, search]);

  const hasFilters = Boolean(searchText || search || departmentFilter || statusFilter);
  function resetFilters() {
    setSearchText(""); setSearch(""); setDepartmentFilter(""); setStatusFilter(""); setPage(1);
  }

  function openAdd() {
    setNotice("");
    setFormState((current) => ({ open: true, officer: null, key: current.key + 1 }));
  }
  async function openEdit(officer) {
    setNotice("");
    setBusyId(idOf(officer));
    try {
      // Load the latest saved details, so the form never starts from an old copy of the list.
      const result = await adminService.officer(idOf(officer));
      setFormState((current) => ({ open: true, officer: result.officer, key: current.key + 1 }));
    } catch (error) {
      setListError(error.message || "Could not load the officer.");
    } finally {
      setBusyId("");
    }
  }
  async function openView(officer) {
    setViewing({ open: true, officer: null, loading: true, error: "" });
    try {
      const result = await adminService.officer(idOf(officer));
      setViewing({ open: true, officer: result.officer, loading: false, error: "" });
    } catch (error) {
      setViewing({ open: true, officer: null, loading: false, error: error.message || "Could not load the officer." });
    }
  }

  function handleSaved(officer, wasEditing) {
    setFormState((current) => ({ ...current, open: false }));
    setNotice(wasEditing ? `Officer ${officer.officerId} updated.` : `Officer ${officer.officerId} added.`);
    if (!wasEditing && page !== 1) setPage(1);
    else loadOfficers();
  }

  async function exportCsv() {
    setExporting(true);
    try {
      const { blob, rowCount } = await adminService.downloadListCsv("officers");
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = "officers.csv";
      document.body.appendChild(link);
      link.click();
      link.remove();
      URL.revokeObjectURL(url);
      setNotice(`Exported ${rowCount} officer record(s).`);
    } catch (error) {
      setListError(error.message || "Could not export officers.");
    } finally {
      setExporting(false);
    }
  }

  const total = pagination?.total ?? 0;
  const totalPages = Math.max(1, pagination?.totalPages || 1);
  const firstShown = total === 0 ? 0 : (page - 1) * PAGE_SIZE + 1;
  const lastShown = Math.min(total, (page - 1) * PAGE_SIZE + officers.length);
  const cardValue = (value) => (summary ? value : "—");

  return (
    <section className="admin-module" aria-labelledby="officer-management-title">
      <header className="admin-module__header">
        <div>
          <p className="admin-eyebrow">Staff directory</p>
          <h1 className="admin-module__title" id="officer-management-title">Officer Management</h1>
          <p className="admin-module__subtitle">
            Keep a directory of officers by department and designation. Officers are staff records, not portal accounts.
          </p>
        </div>
        <Button type="button" variant="secondary" onClick={loadOfficers} disabled={loading}>
          <RotateCcw size={16} aria-hidden="true" /> Refresh
        </Button>
        <Button type="button" variant="secondary" onClick={exportCsv} loading={exporting} loadingText="Exporting…">
          <Download size={16} aria-hidden="true" /> Export CSV
        </Button>
      </header>

      {notice && <p className="admin-notice" role="status">{notice}</p>}

      <div className="off-container">
        <div className="off-top">
          <div className="off-card" aria-live="polite">
            <span className="off-card__icon"><Users size={22} aria-hidden="true" /></span>
            <div><span>Total Officers</span><strong>{cardValue(summary?.total)}</strong></div>
          </div>
          <div className="off-card off-card--active" aria-live="polite">
            <span className="off-card__icon"><CheckCircle2 size={22} aria-hidden="true" /></span>
            <div><span>Active Officers</span><strong>{cardValue(summary?.active)}</strong></div>
          </div>
          <div className="off-card off-card--inactive" aria-live="polite">
            <span className="off-card__icon"><UserMinus size={22} aria-hidden="true" /></span>
            <div><span>Inactive Officers</span><strong>{cardValue(summary?.inactive)}</strong></div>
          </div>
          <Button type="button" className="off-add" onClick={openAdd}>
            <UserPlus size={17} aria-hidden="true" /> Add New Officer
          </Button>
        </div>

        <section className="admin-panel" aria-labelledby="officer-list-title">
          <h2 id="officer-list-title" className="visually-hidden">Officers</h2>
          <div className="off-filters">
            <label className="admin-search">
              <Search size={17} aria-hidden="true" />
              <span className="visually-hidden">Search officers by ID, name or email</span>
              <input value={searchText} maxLength={100} onChange={(event) => setSearchText(event.target.value)}
                placeholder="Search by officer ID, name or email" />
            </label>
            <label className="visually-hidden" htmlFor="officer-department-filter">Filter by department</label>
            <select id="officer-department-filter" className="admin-filter" value={departmentFilter}
              onChange={(event) => { setDepartmentFilter(event.target.value); setPage(1); }}>
              <option value="">All Departments</option>
              {departments.map((department) => (
                <option key={department._id} value={department._id}>{department.name}</option>
              ))}
            </select>
            <label className="visually-hidden" htmlFor="officer-status-filter">Filter by status</label>
            <select id="officer-status-filter" className="admin-filter" value={statusFilter}
              onChange={(event) => { setStatusFilter(event.target.value); setPage(1); }}>
              <option value="">All Status</option>
              <option value="active">Active</option>
              <option value="inactive">Inactive</option>
            </select>
            {hasFilters && (
              <button type="button" className="admin-text-button" onClick={resetFilters}>Reset filters</button>
            )}
          </div>

          {listError && (
            <div className="dept-error">
              <Alert title="Officer Management">{listError}</Alert>
              <Button type="button" variant="secondary" onClick={loadOfficers} disabled={loading}>Try again</Button>
            </div>
          )}

          {loading && officers.length === 0 && !listError ? (
            <p className="admin-empty" role="status">Loading officers…</p>
          ) : !listError && officers.length === 0 ? (
            <p className="admin-empty">
              {hasFilters
                ? "No officers match these filters."
                : "No officers have been added yet. Use Add New Officer to add the first one."}
            </p>
          ) : officers.length > 0 && (
            <>
              <div className="admin-table-wrap" aria-busy={loading}>
                <table className="admin-table off-table">
                  <thead>
                    <tr>
                      <th scope="col">Officer ID</th>
                      <th scope="col">Name</th>
                      <th scope="col">Email</th>
                      <th scope="col">Department</th>
                      <th scope="col">Designation</th>
                      <th scope="col">Assigned Grievances</th>
                      <th scope="col">Status</th>
                      <th scope="col">Action</th>
                    </tr>
                  </thead>
                  <tbody>
                    {officers.map((officer) => {
                      const id = idOf(officer);
                      return (
                        <tr key={id}>
                          <td className="off-table__id">{officer.officerId}</td>
                          <td><strong>{officer.name}</strong></td>
                          <td>{officer.email}</td>
                          <td>
                            {officer.departmentId?.name || "—"}
                            {officer.departmentId?.isActive === false && <span className="admin-table__sub">Department is inactive</span>}
                          </td>
                          <td>{officer.designation}</td>
                          <td><AssignmentCount officer={officer} /></td>
                          <td><StatusBadge status={officer.status} /></td>
                          <td>
                            <div className="admin-row-actions dept-actions">
                              <button type="button" className="admin-text-button" onClick={() => openEdit(officer)}
                                disabled={Boolean(busyId)} aria-label={`Edit ${officer.name}`}>
                                <Pencil size={14} aria-hidden="true" /> {busyId === id ? "Loading…" : "Edit"}
                              </button>
                              <button type="button" className="admin-text-button" onClick={() => openView(officer)}
                                aria-label={`View ${officer.name}`}>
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
                <span>Showing {firstShown}–{lastShown} of {total} officer{total === 1 ? "" : "s"}</span>
                <div className="admin-pagination__controls">
                  <Button type="button" variant="secondary" disabled={page <= 1 || loading} onClick={() => setPage((value) => value - 1)}>Previous</Button>
                  <span>Page {page} of {totalPages}</span>
                  <Button type="button" variant="secondary" disabled={page >= totalPages || loading} onClick={() => setPage((value) => value + 1)}>Next</Button>
                </div>
              </div>
            </>
          )}
        </section>

        <section className="admin-panel off-workload" aria-labelledby="officer-workload-title">
          <h2 id="officer-workload-title">Officer Workload Overview</h2>
          <div className="off-workload__bar" aria-hidden="true" />
          <p role="note">{ASSIGNMENT_MESSAGE}</p>
        </section>
      </div>

      <OfficerFormDialog key={formState.key} open={formState.open} officer={formState.officer} departments={departments}
        onClose={() => setFormState((current) => ({ ...current, open: false }))} onSaved={handleSaved} />
      <ViewDialog open={viewing.open} officer={viewing.officer} loading={viewing.loading} error={viewing.error}
        onClose={() => setViewing((current) => ({ ...current, open: false }))} />
    </section>
  );
}
