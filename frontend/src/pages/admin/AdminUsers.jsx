import { useCallback, useEffect, useState } from "react";
import { Download, RotateCcw, Search, UserPlus } from "lucide-react";
import Alert from "../../components/ui/Alert";
import Button from "../../components/ui/Button";
import TextField from "../../components/ui/TextField";
import ConfirmDialog from "../../components/grievance/ConfirmDialog";
import { useAuth } from "../../context/AuthContext";
import { adminService } from "../../services/adminService";

const PAGE_SIZE = 20;
const EMPTY_FORM = { name: "", email: "", password: "", confirmPassword: "", role: "manager", departmentId: "", isActive: true };

export default function AdminUsers() {
  const { user: signedInUser } = useAuth();
  const [users, setUsers] = useState([]);
  const [departments, setDepartments] = useState([]);
  const [pagination, setPagination] = useState(null);
  const [page, setPage] = useState(1);
  const [roleFilter, setRoleFilter] = useState("");
  const [search, setSearch] = useState("");
  const [form, setForm] = useState(EMPTY_FORM);
  const [editingId, setEditingId] = useState("");
  const [selected, setSelected] = useState({});
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [errorMessage, setErrorMessage] = useState("");
  const [notice, setNotice] = useState("");
  const [pendingBulk, setPendingBulk] = useState(null);
  const [exporting, setExporting] = useState(false);

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const [result, departmentResult] = await Promise.all([
        adminService.users({ page, limit: PAGE_SIZE, role: roleFilter, search }),
        adminService.allDepartments({ active: "true" }),
      ]);
      setUsers(result.users || []);
      setPagination(result.pagination || null);
      setDepartments(departmentResult);
      setErrorMessage("");
    } catch (error) {
      setErrorMessage(error.message || "Could not load user accounts.");
    } finally {
      setLoading(false);
    }
  }, [page, roleFilter, search]);

  useEffect(() => { loadData(); }, [loadData]);

  function updateField(event) {
    const { name, value, checked, type } = event.target;
    setForm((current) => ({ ...current, [name]: type === "checkbox" ? checked : value }));
    setErrorMessage("");
  }

  function editUser(account) {
    setEditingId(account.id || account._id);
    setForm({
      name: account.name || "",
      email: account.email || "",
      password: "",
      confirmPassword: "",
      role: account.role || "citizen",
      departmentId: account.departmentId?._id || account.departmentId || "",
      isActive: account.isActive !== false,
    });
  }

  function resetForm() {
    setEditingId("");
    setForm(EMPTY_FORM);
  }

  async function submit(event) {
    event.preventDefault();
    if (saving) return;
    if (form.password && form.password !== form.confirmPassword) {
      setErrorMessage("Passwords do not match.");
      return;
    }
    if (!editingId && (form.role === "manager" && !form.departmentId)) {
      setErrorMessage("Select a department for this manager.");
      return;
    }
    setSaving(true);
    setErrorMessage("");
    setNotice("");
    try {
      if (editingId) {
        const payload = { name: form.name, role: form.role };
        payload.email = form.email;
        if (form.password) payload.password = form.password;
        if (form.role === "manager") payload.departmentId = form.departmentId;
        if (String(editingId) !== String(signedInUser?.id)) payload.isActive = form.isActive;
        await adminService.updateUser(editingId, payload);
        setNotice("User account updated.");
      } else {
        await adminService.createUser({
          name: form.name,
          email: form.email,
          password: form.password,
          role: form.role,
          ...(form.role === "manager" ? { departmentId: form.departmentId } : {}),
          isActive: form.isActive,
        });
        setNotice("User account created.");
      }
      resetForm();
      await loadData();
    } catch (error) {
      setErrorMessage(error.message || "Could not save the user account.");
    } finally {
      setSaving(false);
    }
  }

  async function runBulk() {
    if (!pendingBulk) return;
    setSaving(true);
    setErrorMessage("");
    try {
      const ids = Object.keys(selected).filter((id) => selected[id]);
      await adminService.bulkUpdateUserStatus(ids, pendingBulk);
      setNotice(`${ids.length} account(s) ${pendingBulk ? "activated" : "deactivated"}.`);
      setSelected({});
      setPendingBulk(null);
      await loadData();
    } catch (error) {
      setErrorMessage(error.message || "Could not update selected accounts.");
    } finally {
      setSaving(false);
    }
  }

  async function exportCsv() {
    setExporting(true);
    try {
      const { blob, rowCount } = await adminService.downloadListCsv("users");
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = "user-accounts.csv";
      document.body.appendChild(link);
      link.click();
      link.remove();
      URL.revokeObjectURL(url);
      setNotice(`Exported ${rowCount} user account(s).`);
    } catch (error) {
      setErrorMessage(error.message || "Could not export user accounts.");
    } finally {
      setExporting(false);
    }
  }

  const selectedIds = Object.keys(selected).filter((id) => selected[id]);
  const totalPages = pagination?.totalPages || 1;

  return (
    <section className="admin-module" aria-labelledby="admin-users-title">
      <header className="admin-module__header">
        <div>
          <p className="admin-eyebrow">People and permissions</p>
          <h1 className="admin-module__title" id="admin-users-title">User Accounts</h1>
          <p className="admin-module__subtitle">Create administrator/manager accounts and manage account role or active status.</p>
        </div>
        <Button type="button" variant="secondary" onClick={loadData} disabled={loading}>
          <RotateCcw size={16} aria-hidden="true" /> Refresh
        </Button>
        <Button type="button" variant="secondary" onClick={exportCsv} loading={exporting} loadingText="Exporting…">
          <Download size={16} aria-hidden="true" /> Export CSV
        </Button>
      </header>

      {errorMessage && <Alert title="User management">{errorMessage}</Alert>}
      {notice && <p className="admin-notice" role="status">{notice}</p>}

      <div className="admin-module__grid">
        <form className="admin-panel admin-management-form" onSubmit={submit}>
          <h2>{editingId ? "Edit user" : "Create user"}</h2>
          <TextField id="admin-user-name" name="name" label="Full name" required value={form.name} onChange={updateField} readOnly={saving} />
          <TextField id="admin-user-email" name="email" label="Email address" type="email" required={!editingId}
            value={form.email} onChange={updateField} readOnly={saving} />
          <label className="admin-native-field" htmlFor="admin-user-role">
            <span>Role</span>
            <select id="admin-user-role" name="role" value={form.role} onChange={updateField} disabled={saving || String(editingId) === String(signedInUser?.id)}>
              {editingId && <option value="citizen">Citizen</option>}
              <option value="manager">Department Manager</option>
              <option value="admin">Administrator</option>
            </select>
          </label>
          {form.role === "manager" && (
            <label className="admin-native-field" htmlFor="admin-user-department">
              <span>Department</span>
              <select id="admin-user-department" name="departmentId" value={form.departmentId} onChange={updateField} disabled={saving} required>
                <option value="">Select department</option>
                {departments.map((department) => <option key={department._id} value={department._id}>{department.name}</option>)}
              </select>
            </label>
          )}
          {(!editingId || true) && (
            <>
              <TextField id="admin-user-password" name="password" label={editingId ? "New password (optional)" : "Password"} type="password" required={!editingId}
                value={form.password} onChange={updateField} readOnly={saving} />
              <TextField id="admin-user-confirm-password" name="confirmPassword" label={editingId ? "Confirm new password" : "Confirm password"} type="password" required={!editingId}
                value={form.confirmPassword} onChange={updateField} readOnly={saving} />
            </>
          )}
          {String(editingId) !== String(signedInUser?.id) && (
            <label className="admin-check-field">
              <input type="checkbox" name="isActive" checked={form.isActive} onChange={updateField} disabled={saving} />
              <span>Account is active</span>
            </label>
          )}
          <div className="admin-form-actions">
            <Button type="submit" loading={saving} loadingText="Saving…">
              <UserPlus size={16} aria-hidden="true" /> {editingId ? "Save changes" : "Create user"}
            </Button>
            {editingId && <Button type="button" variant="secondary" onClick={resetForm}>Cancel</Button>}
          </div>
        </form>

        <section className="admin-panel" aria-labelledby="admin-user-list-title">
          <div className="admin-list-toolbar admin-list-toolbar--wrap">
            <h2 id="admin-user-list-title">All accounts</h2>
            <div className="admin-list-filters">
              <label className="admin-search">
                <Search size={17} aria-hidden="true" />
                <span className="visually-hidden">Search accounts</span>
                <input value={search} onChange={(event) => { setSearch(event.target.value); setPage(1); }} placeholder="Search name or email" />
              </label>
              <select className="admin-filter" value={roleFilter} onChange={(event) => { setRoleFilter(event.target.value); setPage(1); }}>
                <option value="">All roles</option>
                <option value="admin">Administrators</option>
                <option value="manager">Managers</option>
                <option value="citizen">Citizens</option>
              </select>
            </div>
          </div>
          {selectedIds.length > 0 && (
            <div className="admin-form-actions">
              <Button type="button" variant="secondary" disabled={saving} onClick={() => setPendingBulk(true)}>Activate selected</Button>
              <Button type="button" variant="secondary" disabled={saving} onClick={() => setPendingBulk(false)}>Deactivate selected</Button>
            </div>
          )}
          {loading ? <p className="admin-empty">Loading accounts…</p> : users.length === 0 ? <p className="admin-empty">No accounts match these filters.</p> : (
            <div className="admin-table-wrap">
              <table className="admin-table">
                <thead><tr><th><span className="visually-hidden">Select</span></th><th>Account</th><th>Role</th><th>Status</th><th>Action</th></tr></thead>
                <tbody>
                  {users.map((account) => {
                    const id = account.id || account._id;
                    const isSelf = String(id) === String(signedInUser?.id);
                    return (
                      <tr key={id}>
                        <td><input type="checkbox" checked={Boolean(selected[id])} disabled={isSelf}
                          onChange={(event) => setSelected((current) => ({ ...current, [id]: event.target.checked }))} /></td>
                        <td><strong>{account.name}</strong><span className="admin-table__sub">{account.email}</span></td>
                        <td>{account.role}</td>
                        <td><span className={`admin-status ${account.isActive === false ? "admin-status--inactive" : ""}`}>{account.isActive === false ? "Inactive" : "Active"}</span></td>
                        <td><Button type="button" variant="secondary" onClick={() => editUser(account)}>Edit</Button></td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
          {pagination?.totalPages > 1 && (
            <div className="admin-pagination">
              <span>Page {page} of {totalPages}</span>
              <div className="admin-pagination__controls">
                <Button type="button" variant="secondary" disabled={page <= 1} onClick={() => setPage((value) => value - 1)}>Previous</Button>
                <Button type="button" variant="secondary" disabled={page >= totalPages} onClick={() => setPage((value) => value + 1)}>Next</Button>
              </div>
            </div>
          )}
        </section>
      </div>

      <ConfirmDialog
        open={pendingBulk !== null}
        title={`${pendingBulk ? "Activate" : "Deactivate"} selected accounts?`}
        message="This changes account access immediately. The selected users will need to sign in again if they are deactivated."
        confirmLabel={pendingBulk ? "Activate" : "Deactivate"}
        cancelLabel="Cancel"
        busy={saving}
        onConfirm={runBulk}
        onCancel={() => setPendingBulk(null)}
      />
    </section>
  );
}
