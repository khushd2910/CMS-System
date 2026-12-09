import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Download, Pencil, RotateCcw, Search, UserPlus } from "lucide-react";
import Alert from "../../components/ui/Alert";
import Button from "../../components/ui/Button";
import TextField from "../../components/ui/TextField";
import ConfirmDialog from "../../components/grievance/ConfirmDialog";
import { adminService } from "../../services/adminService";

const EMPTY_FORM = {
  name: "",
  email: "",
  contactNumber: "",
  departmentId: "",
  isActive: true,
};

function managerForm(manager) {
  return {
    name: manager.name || "",
    email: manager.email || "",
    contactNumber: manager.contactNumber || "",
    departmentId: manager.departmentId?._id || manager.departmentId || "",
    isActive: manager.isActive !== false,
  };
}

export default function AdminManagers() {
  const [managers, setManagers] = useState([]);
  const [departments, setDepartments] = useState([]);
  const [form, setForm] = useState(EMPTY_FORM);
  const [editingId, setEditingId] = useState("");
  const [search, setSearch] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const [departmentFilter, setDepartmentFilter] = useState("");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [errorMessage, setErrorMessage] = useState("");
  const [notice, setNotice] = useState("");
  const [exporting, setExporting] = useState(false);
  const [pendingStatus, setPendingStatus] = useState(null);
  const [statusSaving, setStatusSaving] = useState(false);
  const [selectedIds, setSelectedIds] = useState([]);
  const [pendingBulkStatus, setPendingBulkStatus] = useState(null);
  const [page, setPage] = useState(1);
  const [pagination, setPagination] = useState(null);
  const requestId = useRef(0);
  const PAGE_SIZE = 10;

  const loadData = useCallback(async () => {
    const currentRequest = ++requestId.current;
    setLoading(true);
    try {
      const managerResult = await adminService.managers({ page, limit: PAGE_SIZE, search: debouncedSearch, departmentId: departmentFilter });
      if (currentRequest !== requestId.current) return;
      setManagers(managerResult.managers);
      setSelectedIds([]);
      setPagination(managerResult.pagination || null);
      setErrorMessage("");
    } catch (error) {
      if (currentRequest === requestId.current) setErrorMessage(error.message || "Could not load manager data.");
    } finally {
      if (currentRequest === requestId.current) setLoading(false);
    }
  }, [page, debouncedSearch, departmentFilter]);

  useEffect(() => {
    const timer = setTimeout(() => setDebouncedSearch(search), 300);
    return () => clearTimeout(timer);
  }, [search]);

  useEffect(() => {
    let alive = true;
    adminService.allDepartments({ limit: 100 }).then((result) => { if (alive) setDepartments(result); })
      .catch((error) => { if (alive) setErrorMessage(error.message || "Could not load departments."); });
    return () => { alive = false; };
  }, []);

  useEffect(() => {
    loadData();
  }, [loadData]);

  // The department being edited stays in the dropdown even if it was deactivated later, so the form
  // always shows where the manager really is. New choices are limited to active departments.
  const editingManager = managers.find((manager) => (manager.id || manager._id) === editingId);
  const currentDepartmentId = String(editingManager?.departmentId?._id || editingManager?.departmentId || "");
  const departmentOptions = useMemo(
    () => departments.filter((department) => department.isActive !== false || String(department._id) === currentDepartmentId),
    [departments, currentDepartmentId]
  );
  const visibleManagers = managers;

  function updateField(event) {
    const { name, value, checked, type } = event.target;
    setForm((current) => ({ ...current, [name]: type === "checkbox" ? checked : value }));
    setErrorMessage("");
    setNotice("");
  }

  function editManager(manager) {
    setForm(managerForm(manager));
    setEditingId(manager.id || manager._id);
    setErrorMessage("");
    setNotice("");
    document.getElementById("manager-name")?.focus();
  }

  function resetForm() {
    setForm(EMPTY_FORM);
    setEditingId("");
  }

  async function handleSubmit(event) {
    event.preventDefault();
    if (saving) return;
    setSaving(true);
    setErrorMessage("");
    setNotice("");
    try {
      const payload = {
        name: form.name,
        email: form.email,
        contactNumber: form.contactNumber,
        // When editing, send the department only if it was really changed. A manager whose department
        // was deactivated can then still have their other details updated.
        ...(!editingId || form.departmentId !== currentDepartmentId ? { departmentId: form.departmentId } : {}),
        isActive: form.isActive,
      };
      if (editingId) {
        await adminService.updateManager(editingId, payload);
        setNotice("Manager details updated.");
      } else {
        await adminService.createManager(payload);
        setNotice("Manager account created. A password setup link has been emailed.");
      }
      resetForm();
      await loadData();
    } catch (error) {
      setErrorMessage(error.message || "Could not save manager.");
    } finally {
      setSaving(false);
    }
  }

  async function toggleActive(manager) {
    setPendingStatus(manager);
  }

  async function confirmToggleActive() {
    if (!pendingStatus || statusSaving) return;
    const manager = pendingStatus;
    const id = manager.id || manager._id;
    setStatusSaving(true);
    try {
      await adminService.updateManager(id, { isActive: manager.isActive === false });
      setNotice(`${manager.name} ${manager.isActive === false ? "activated" : "deactivated"}.`);
      setPendingStatus(null);
      await loadData();
    } catch (error) {
      setErrorMessage(error.message || "Could not update manager status.");
    } finally {
      setStatusSaving(false);
    }
  }

  async function confirmBulkStatus() {
    if (!pendingBulkStatus || statusSaving || !selectedIds.length) return;
    setStatusSaving(true);
    try {
      const result = await adminService.bulkUpdateManagerStatus(selectedIds, pendingBulkStatus);
      setNotice(`${result.updated} manager account(s) ${pendingBulkStatus ? "activated" : "deactivated"}.`);
      setPendingBulkStatus(null);
      await loadData();
    } catch (error) {
      setErrorMessage(error.message || "Could not update selected managers.");
    } finally { setStatusSaving(false); }
  }

  async function exportCsv() {
    setExporting(true);
    try {
      const { blob, rowCount } = await adminService.downloadListCsv("managers");
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = "department-managers.csv";
      document.body.appendChild(link);
      link.click();
      link.remove();
      URL.revokeObjectURL(url);
      setNotice(`Exported ${rowCount} manager account(s).`);
    } catch (error) {
      setErrorMessage(error.message || "Could not export managers.");
    } finally {
      setExporting(false);
    }
  }

  return (
    <section className="admin-module" aria-labelledby="manager-management-title">
      <header className="admin-module__header">
        <div>
          <p className="admin-eyebrow">People and permissions</p>
          <h1 className="admin-module__title" id="manager-management-title">Department Managers</h1>
          <p className="admin-module__subtitle">Create and manage staff accounts. Managers cannot register themselves or change their assigned department.</p>
        </div>
        <Button type="button" variant="secondary" onClick={loadData} disabled={loading}>
          <RotateCcw size={16} aria-hidden="true" /> Refresh
        </Button>
        <Button type="button" variant="secondary" onClick={exportCsv} loading={exporting} loadingText="Exporting…">
          <Download size={16} aria-hidden="true" /> Export CSV
        </Button>
      </header>

      {errorMessage && <Alert title="Manager management">{errorMessage}</Alert>}
      {notice && <p className="admin-notice" role="status">{notice}</p>}

      <div className="admin-module__grid">
        <form className="admin-panel admin-management-form" onSubmit={handleSubmit}>
          <h2>{editingId ? "Edit manager" : "Create manager account"}</h2>
          <TextField id="manager-name" name="name" label="Full name" required minLength={2}
            value={form.name} onChange={updateField} readOnly={saving} />
          <TextField id="manager-email" name="email" label="Email address" type="email" required
            autoComplete="email" value={form.email} onChange={updateField} readOnly={saving} />
          <TextField id="manager-contact-number" name="contactNumber" label="Work contact number" type="tel"
            autoComplete="work tel" value={form.contactNumber} onChange={updateField} readOnly={saving} />
          <label className="admin-native-field" htmlFor="manager-department">
            <span>Assigned department <b aria-hidden="true">*</b></span>
            <select id="manager-department" name="departmentId" value={form.departmentId}
              onChange={updateField} disabled={saving} required>
              <option value="">Select an active department</option>
              {departmentOptions.map((department) => (
                <option key={department._id} value={department._id}>
                  {department.name}{department.isActive === false ? " (inactive)" : ""}
                </option>
              ))}
            </select>
          </label>
          <label className="admin-check-field">
            <input type="checkbox" name="isActive" checked={form.isActive} onChange={updateField} disabled={saving} />
            <span>Account is active</span>
          </label>
          <div className="admin-form-actions">
            <Button type="submit" loading={saving} loadingText="Saving…">
              <UserPlus size={17} aria-hidden="true" /> {editingId ? "Save changes" : "Create manager"}
            </Button>
            {editingId && <Button type="button" variant="secondary" onClick={resetForm}>Cancel</Button>}
          </div>
        </form>

        <section className="admin-panel" aria-labelledby="manager-list-title">
          <div className="admin-list-toolbar admin-list-toolbar--wrap">
            <h2 id="manager-list-title">All managers</h2>
            <div className="admin-list-filters">
              <label className="admin-search">
                <Search size={17} aria-hidden="true" />
                <span className="visually-hidden">Search managers</span>
                <input value={search}                 onChange={(event) => { setSearch(event.target.value); setPage(1); }} placeholder="Search managers" />
              </label>
              <label className="visually-hidden" htmlFor="manager-filter">Filter by department</label>
              <select id="manager-filter" className="admin-filter" value={departmentFilter}
                onChange={(event) => { setDepartmentFilter(event.target.value); setPage(1); }}>
                <option value="">All departments</option>
                {departments.map((department) => (
                  <option key={department._id} value={department._id}>{department.name}</option>
                ))}
              </select>
            </div>
            {selectedIds.length > 0 && <div className="admin-form-actions"><span>{selectedIds.length} selected</span><Button type="button" variant="secondary" onClick={() => setPendingBulkStatus(true)}>Activate selected</Button><Button type="button" variant="secondary" onClick={() => setPendingBulkStatus(false)}>Deactivate selected</Button></div>}
          </div>
          {loading ? (
            <p className="admin-empty">Loading managers…</p>
          ) : visibleManagers.length === 0 ? (
            <p className="admin-empty">No managers match these filters.</p>
          ) : (
            <div className="admin-table-wrap">
              <table className="admin-table">
                <thead>
                  <tr><th><span className="visually-hidden">Select</span></th><th>Manager</th><th>Department</th><th>Status</th><th><span className="visually-hidden">Actions</span></th></tr>
                </thead>
                <tbody>
                  {visibleManagers.map((manager) => {
                    const id = manager.id || manager._id;
                    return (
                      <tr key={id}>
                        <td><input type="checkbox" aria-label={`Select ${manager.name}`} checked={selectedIds.includes(id)} onChange={(event) => setSelectedIds((current) => event.target.checked ? [...current, id] : current.filter((value) => value !== id))} /></td>
                        <td>
                          <strong>{manager.name}</strong>
                          <span className="admin-table__sub">{manager.email}{manager.contactNumber ? ` · ${manager.contactNumber}` : ""}</span>
                        </td>
                        <td>
                          {manager.departmentId?.name || "Unassigned"}
                          {manager.departmentId?.isActive === false && (
                            <span className="admin-table__sub">Department is inactive</span>
                          )}
                        </td>
                        <td><span className={`admin-status ${manager.isActive === false ? "admin-status--inactive" : ""}`}>
                          {manager.isActive === false ? "Inactive" : "Active"}
                        </span></td>
                        <td>
                          <div className="admin-row-actions">
                            <button type="button" className="admin-icon-button" onClick={() => editManager(manager)} aria-label={`Edit ${manager.name}`}>
                              <Pencil size={16} />
                            </button>
                            <button type="button" className="admin-text-button" onClick={() => toggleActive(manager)}>
                              {manager.isActive === false ? "Activate" : "Deactivate"}
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
          {pagination?.totalPages > 1 && (
            <div className="admin-pagination">
              <span>Page {page} of {pagination.totalPages}</span>
              <div className="admin-pagination__controls">
                <Button type="button" variant="secondary" disabled={page <= 1 || loading} onClick={() => setPage((value) => value - 1)}>Previous</Button>
                <Button type="button" variant="secondary" disabled={page >= pagination.totalPages || loading} onClick={() => setPage((value) => value + 1)}>Next</Button>
              </div>
            </div>
          )}
        </section>
      </div>
      <ConfirmDialog
        open={Boolean(pendingStatus)}
        title={`${pendingStatus?.isActive === false ? "Activate" : "Deactivate"} ${pendingStatus?.name || "manager"}?`}
        message="This immediately changes account access. The manager will need to sign in again if deactivated."
        confirmLabel={pendingStatus?.isActive === false ? "Activate" : "Deactivate"}
        cancelLabel="Cancel"
        onConfirm={confirmToggleActive}
        busy={statusSaving}
        error={errorMessage}
        onCancel={() => setPendingStatus(null)}
      />
      <ConfirmDialog open={pendingBulkStatus !== null} title={`${pendingBulkStatus ? "Activate" : "Deactivate"} selected managers?`} message={`This will update ${selectedIds.length} selected manager account(s).`} confirmLabel="Confirm update" busy={statusSaving} error={errorMessage} onConfirm={confirmBulkStatus} onCancel={() => { if (!statusSaving) setPendingBulkStatus(null); }} />
    </section>
  );
}
