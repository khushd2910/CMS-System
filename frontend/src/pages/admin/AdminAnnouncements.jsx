import { useCallback, useEffect, useRef, useState } from "react";
import { Eye, Megaphone, Pencil, RotateCcw, Search, Trash2 } from "lucide-react";
import Alert from "../../components/ui/Alert";
import Button from "../../components/ui/Button";
import SelectField from "../../components/ui/SelectField";
import TextField from "../../components/ui/TextField";
import ConfirmDialog from "../../components/grievance/ConfirmDialog";
import { adminService } from "../../services/adminService";
import {
  DESCRIPTION_MAX, EMPTY_FORM, TITLE_MAX,
  formatDay, formatWhen, stateLabel, toForm, toPayload, todayInIndia, validateForm,
} from "../../utils/announcements";

const PAGE_SIZE = 8;
const HISTORY_PAGE_SIZE = 6;
const STATUS_FILTERS = [
  { value: "all", label: "All" },
  { value: "draft", label: "Drafts" },
  { value: "scheduled", label: "Scheduled" },
  { value: "active", label: "Active" },
  { value: "expired", label: "Expired" },
];

function Pager({ pagination, onPage, disabled }) {
  if (!pagination || pagination.totalPages <= 1) return null;
  return (
    <div className="admin-pagination">
      <span>Page {pagination.page} of {pagination.totalPages} · {pagination.total} total</span>
      <div className="admin-pagination__controls">
        <Button type="button" variant="secondary" disabled={disabled || pagination.page <= 1} onClick={() => onPage(pagination.page - 1)}>Previous</Button>
        <Button type="button" variant="secondary" disabled={disabled || pagination.page >= pagination.totalPages} onClick={() => onPage(pagination.page + 1)}>Next</Button>
      </div>
    </div>
  );
}

// Read-only details of one announcement, in the browser's own <dialog> (focus trap and Esc come for free).
// The text is rendered as plain text by React, so anything typed into an announcement can never run as markup.
function DetailsDialog({ announcement, onClose }) {
  const ref = useRef(null);
  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (announcement && !dialog.open) dialog.showModal();
    if (!announcement && dialog.open) dialog.close();
  }, [announcement]);
  const a = announcement;
  return (
    <dialog ref={ref} className="confirm-dialog ann-details" aria-labelledby="ann-details-title"
      onCancel={(event) => { event.preventDefault(); onClose(); }}>
      {a && (
        <div>
          <h2 id="ann-details-title">{a.title}</h2>
          <span className={`ann-state ann-state--${a.state}`}>{stateLabel(a.state)}</span>
          <p className="ann-details__text">{a.description}</p>
          <dl className="ann-details__list">
            <div><dt>Target audience</dt><dd>{a.audienceLabel}</dd></div>
            <div><dt>Publication date</dt><dd>{formatDay(a.publishDate)}</dd></div>
            <div><dt>Expiry date</dt><dd>{formatDay(a.expiryDate)}</dd></div>
            <div><dt>Status</dt><dd>{stateLabel(a.state)}{a.status === "published" && a.state !== "active" ? " (published)" : ""}</dd></div>
            <div><dt>Eligible recipients</dt><dd>{typeof a.recipientCount === "number" ? a.recipientCount : "Not available"} active {a.audience === "department" ? "manager" : "citizen"} account(s)</dd></div>
            <div><dt>Created</dt><dd>{formatWhen(a.createdAt)}{a.createdBy?.name ? ` by ${a.createdBy.name}` : ""}</dd></div>
            <div><dt>Last updated</dt><dd>{formatWhen(a.updatedAt)}{a.updatedBy?.name ? ` by ${a.updatedBy.name}` : ""}</dd></div>
          </dl>
          <div className="confirm-dialog__actions">
            <Button type="button" onClick={onClose}>Close</Button>
          </div>
        </div>
      )}
    </dialog>
  );
}

export default function AdminAnnouncements() {
  // ---- form ----
  const [form, setForm] = useState(EMPTY_FORM);
  const [errors, setErrors] = useState({});
  const [editing, setEditing] = useState(null); // the announcement being edited (as loaded from the server)
  const [saving, setSaving] = useState(false);
  const submitting = useRef(false); // blocks a second click before React has re-rendered
  const [formMessage, setFormMessage] = useState("");
  const [notice, setNotice] = useState("");
  const titleRef = useRef(null);
  const formRef = useRef(null);

  // ---- departments ----
  const [departments, setDepartments] = useState([]);
  const [departmentsLoading, setDepartmentsLoading] = useState(true);
  const [departmentsError, setDepartmentsError] = useState("");

  // ---- table ----
  const [list, setList] = useState({ announcements: [], pagination: null });
  const [page, setPage] = useState(1);
  const [statusFilter, setStatusFilter] = useState("all");
  const [searchText, setSearchText] = useState("");
  const [search, setSearch] = useState("");
  const [listLoading, setListLoading] = useState(true);
  const [listError, setListError] = useState("");

  // ---- history ----
  const [history, setHistory] = useState({ history: [], pagination: null });
  const [historyPage, setHistoryPage] = useState(1);
  const [historyLoading, setHistoryLoading] = useState(true);
  const [historyError, setHistoryError] = useState("");

  // ---- view / delete ----
  const [viewing, setViewing] = useState(null);
  const [rowBusy, setRowBusy] = useState("");
  const [toDelete, setToDelete] = useState(null);
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState("");

  const loadDepartments = useCallback(async () => {
    setDepartmentsLoading(true);
    try {
      const result = await adminService.activeDepartments();
      setDepartments(result.departments || []);
      setDepartmentsError("");
    } catch (error) {
      setDepartmentsError(error.message || "Could not load departments.");
    } finally {
      setDepartmentsLoading(false);
    }
  }, []);

  const loadList = useCallback(async () => {
    setListLoading(true);
    try {
      const result = await adminService.announcements({ page, limit: PAGE_SIZE, status: statusFilter, search });
      setList(result);
      setListError("");
      // The last page may have emptied after a delete: step back one page.
      if (result.announcements.length === 0 && page > 1) setPage(page - 1);
    } catch (error) {
      setListError(error.message || "Could not load announcements.");
    } finally {
      setListLoading(false);
    }
  }, [page, statusFilter, search]);

  const loadHistory = useCallback(async () => {
    setHistoryLoading(true);
    try {
      setHistory(await adminService.announcementHistory({ page: historyPage, limit: HISTORY_PAGE_SIZE }));
      setHistoryError("");
    } catch (error) {
      setHistoryError(error.message || "Could not load notification history.");
    } finally {
      setHistoryLoading(false);
    }
  }, [historyPage]);

  useEffect(() => { loadDepartments(); }, [loadDepartments]);
  useEffect(() => { loadList(); }, [loadList]);
  useEffect(() => { loadHistory(); }, [loadHistory]);

  function refreshAll() {
    loadList();
    loadHistory();
  }

  function setField(event) {
    const { name, value } = event.target;
    setForm((current) => ({ ...current, [name]: value, ...(name === "audience" && value === "all_citizens" ? { departmentId: "" } : {}) }));
    setErrors((current) => ({ ...current, [name]: undefined }));
    setFormMessage("");
    setNotice("");
  }

  function resetForm() {
    setForm(EMPTY_FORM);
    setErrors({});
    setEditing(null);
    setFormMessage("");
  }

  // intent: "publish" | "draft" (create or edit a draft) | "update" (edit a published announcement)
  async function submit(intent) {
    if (submitting.current) return;
    setNotice("");
    setFormMessage("");
    const publishing = intent === "publish";
    const wasPublished = editing?.status === "published";
    // Same rules as the server: a date may not be in the past when it is published, or when it is changed on a published one.
    const checkStart = publishing || (wasPublished && editing && form.publishDate !== editing.publishDate);
    const checkEnd = publishing || (wasPublished && editing && form.expiryDate !== editing.expiryDate);
    const found = validateForm(form, { checkStart: Boolean(checkStart), checkEnd: Boolean(checkEnd), today: todayInIndia() });
    if (Object.keys(found).length) {
      setErrors(found);
      setFormMessage("Please correct the highlighted fields.");
      const first = ["title", "description", "publishDate", "expiryDate", "departmentId"].find((key) => found[key]);
      document.getElementById(`ann-${first || "title"}`)?.focus();
      return;
    }
    setErrors({});
    submitting.current = true;
    setSaving(intent);
    try {
      const payload = toPayload(form);
      let saved;
      if (editing) {
        if (publishing) payload.status = "published";
        saved = (await adminService.updateAnnouncement(editing.id, payload)).announcement;
      } else {
        payload.status = publishing ? "published" : "draft";
        saved = (await adminService.createAnnouncement(payload)).announcement;
      }
      resetForm();
      setNotice(publishing
        ? `“${saved.title}” was published${saved.state === "scheduled" ? ` and will go live on ${formatDay(saved.publishDate)}` : ""}.`
        : editing ? `“${saved.title}” was updated.` : `“${saved.title}” was saved as a draft.`);
      if (page !== 1) setPage(1); else loadList();
      if (historyPage !== 1) setHistoryPage(1); else loadHistory();
    } catch (error) {
      setFormMessage(error.message || "The announcement could not be saved.");
    } finally {
      submitting.current = false;
      setSaving(false);
    }
  }

  async function startEdit(row) {
    setRowBusy(row.id);
    setNotice("");
    try {
      const { announcement } = await adminService.announcement(row.id);
      setEditing(announcement);
      setForm(toForm(announcement));
      setErrors({});
      setFormMessage("");
      formRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
      titleRef.current?.focus();
    } catch (error) {
      setListError(error.message || "Could not open this announcement.");
      loadList();
    } finally {
      setRowBusy("");
    }
  }

  async function startView(row) {
    setRowBusy(row.id);
    try {
      setViewing((await adminService.announcement(row.id)).announcement);
    } catch (error) {
      setListError(error.message || "Could not open this announcement.");
      loadList();
    } finally {
      setRowBusy("");
    }
  }

  async function confirmDelete() {
    if (!toDelete || deleting) return;
    setDeleting(true);
    setDeleteError("");
    try {
      await adminService.deleteAnnouncement(toDelete.id);
      if (editing?.id === toDelete.id) resetForm();
      setNotice(`“${toDelete.title}” was deleted.`);
      setToDelete(null);
      refreshAll();
    } catch (error) {
      setDeleteError(error.message || "The announcement could not be deleted.");
    } finally {
      setDeleting(false);
    }
  }

  // A department that is no longer active is not in the drop-down, but an announcement already using it must still show it.
  const departmentOptions = departments.map((d) => ({ value: d._id || d.id, text: d.name }));
  if (form.departmentId && !departmentOptions.some((o) => o.value === form.departmentId) && editing?.department) {
    departmentOptions.push({ value: form.departmentId, text: `${editing.department.name} (inactive)` });
  }
  const isDraftEdit = editing && editing.status !== "published";
  const isPublishedEdit = editing && editing.status === "published";
  const rows = list.announcements;
  const historyRows = history.history;

  return (
    <section className="admin-module ann" aria-labelledby="ann-title">
      <header className="admin-module__header">
        <div>
          <p className="admin-eyebrow">Public communication</p>
          <h1 className="admin-module__title" id="ann-title">Notifications &amp; Announcements</h1>
          <p className="admin-module__subtitle">Publish announcements for all citizens or one department, and review what was sent.</p>
        </div>
        <Button type="button" variant="secondary" onClick={() => { refreshAll(); loadDepartments(); }} disabled={listLoading || historyLoading}>
          <RotateCcw size={16} aria-hidden="true" /> Refresh
        </Button>
      </header>

      {notice && <p className="admin-notice" role="status">{notice}</p>}

      <div className="ann-grid">
        {/* ---------------- Left: Create Public Announcement ---------------- */}
        <form className="admin-panel ann-form" ref={formRef} noValidate onSubmit={(event) => event.preventDefault()} aria-labelledby="ann-form-title">
          <h2 id="ann-form-title" className="ann-heading"><Megaphone size={22} aria-hidden="true" />
            {editing ? "Edit Public Announcement" : "Create Public Announcement"}</h2>
          {editing && (
            <p className="ann-editing">Editing “{editing.title}” · {stateLabel(editing.state)}.
              {isPublishedEdit ? " Its published status stays as it is." : " It is still a draft and is not visible to the public."}</p>
          )}
          {formMessage && <Alert title="Announcement">{formMessage}</Alert>}

          <TextField id="ann-title-input" ref={titleRef} name="title" label="Announcement Title" required
            placeholder="Enter title…" maxLength={TITLE_MAX} value={form.title} onChange={setField} readOnly={Boolean(saving)}
            error={errors.title} hint={`${form.title.length}/${TITLE_MAX}`} />
          <div className={`field ${errors.description ? "field--invalid" : ""}`}>
            <label className="field__label" htmlFor="ann-description">Description <span className="field__required" aria-hidden="true">*</span></label>
            <textarea id="ann-description" name="description" className="field__input ann-textarea" rows={5} required
              placeholder="Enter description…" maxLength={DESCRIPTION_MAX} value={form.description} onChange={setField} readOnly={Boolean(saving)}
              aria-invalid={errors.description ? "true" : undefined} aria-describedby={errors.description ? "ann-description-error" : undefined} />
            <p className="field__hint ann-counter">{form.description.length}/{DESCRIPTION_MAX}</p>
            {errors.description && <p className="field__error" id="ann-description-error">{errors.description}</p>}
          </div>

          <div className="ann-dates">
            <TextField id="ann-publishDate" name="publishDate" type="date" label="Publication Date" required
              min={editing && isPublishedEdit ? undefined : todayInIndia()}
              value={form.publishDate} onChange={setField} readOnly={Boolean(saving)} error={errors.publishDate} />
            <TextField id="ann-expiryDate" name="expiryDate" type="date" label="Expiry Date" required
              min={form.publishDate || undefined} value={form.expiryDate} onChange={setField} readOnly={Boolean(saving)} error={errors.expiryDate} />
          </div>

          <fieldset className="ann-audience" disabled={Boolean(saving)}>
            <legend className="field__label">Target Audience <span className="field__required" aria-hidden="true">*</span></legend>
            <label><input type="radio" name="audience" value="all_citizens" checked={form.audience === "all_citizens"} onChange={setField} /> All Citizens</label>
            <label><input type="radio" name="audience" value="department" checked={form.audience === "department"} onChange={setField} /> Specific Department</label>
            {errors.audience && <p className="field__error">{errors.audience}</p>}
          </fieldset>
          {form.audience === "department" && (
            <>
              <SelectField id="ann-departmentId" name="departmentId" label="Department" required placeholder={departmentsLoading ? "Loading departments…" : "Select a department"}
                options={departmentOptions} value={form.departmentId} onChange={setField} error={errors.departmentId}
                disabled={Boolean(saving) || departmentsLoading} />
              {departmentsError && (
                <p className="field__error" role="alert">{departmentsError}{" "}
                  <button type="button" className="admin-text-button" onClick={loadDepartments}>Try again</button></p>
              )}
              {!departmentsLoading && !departmentsError && departmentOptions.length === 0 && (
                <p className="field__hint">No active departments exist yet. Create one under Department Management first.</p>
              )}
            </>
          )}

          <div className="admin-form-actions ann-actions">
            {isPublishedEdit ? (
              <Button type="button" loading={saving === "update"} loadingText="Saving…" disabled={Boolean(saving)} onClick={() => submit("update")}>Update Announcement</Button>
            ) : (
              <>
                <Button type="button" loading={saving === "publish"} loadingText="Publishing…" disabled={Boolean(saving)} onClick={() => submit("publish")}>Publish</Button>
                <Button type="button" variant="secondary" loading={saving === "draft"} loadingText="Saving…" disabled={Boolean(saving)} onClick={() => submit("draft")}>
                  {isDraftEdit ? "Save Draft" : "Save as Draft"}
                </Button>
              </>
            )}
            {editing && <Button type="button" variant="secondary" disabled={Boolean(saving)} onClick={resetForm}>Cancel</Button>}
          </div>
          <p className="field__hint">Drafts are never shown to the public. Dates use Indian Standard Time.</p>
        </form>

        {/* ---------------- Right: management + history ---------------- */}
        <div className="ann-right">
          <section className="admin-panel" aria-labelledby="ann-manage-title">
            <div className="admin-list-toolbar">
              <h2 id="ann-manage-title" className="ann-heading">Notification Management</h2>
              <div className="ann-filters">
                <label className="admin-search">
                  <Search size={17} aria-hidden="true" />
                  <span className="visually-hidden">Search announcements by title</span>
                  <input value={searchText} maxLength={100} placeholder="Search title"
                    onChange={(event) => setSearchText(event.target.value)}
                    onKeyDown={(event) => { if (event.key === "Enter") { setPage(1); setSearch(searchText.trim()); } }}
                    onBlur={() => { if (searchText.trim() !== search) { setPage(1); setSearch(searchText.trim()); } }} />
                </label>
                <label className="visually-hidden" htmlFor="ann-status-filter">Filter by status</label>
                <select id="ann-status-filter" className="field__input field__select ann-filter-select" value={statusFilter}
                  onChange={(event) => { setPage(1); setStatusFilter(event.target.value); }}>
                  {STATUS_FILTERS.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
                </select>
              </div>
            </div>
            {listError && <Alert title="Announcements">{listError}</Alert>}
            {listLoading && rows.length === 0 ? (
              <p className="admin-empty" role="status">Loading announcements…</p>
            ) : rows.length === 0 && !listError ? (
              <p className="admin-empty">{search || statusFilter !== "all" ? "No announcements match these filters." : "No announcements have been created yet."}</p>
            ) : rows.length > 0 && (
              <div className="admin-table-wrap" aria-busy={listLoading}>
                <table className="admin-table ann-table">
                  <caption className="visually-hidden">Announcements</caption>
                  <thead>
                    <tr><th scope="col">Title</th><th scope="col">Target Audience</th><th scope="col">Publish Date</th><th scope="col">Expiry Date</th><th scope="col">Action</th></tr>
                  </thead>
                  <tbody>
                    {rows.map((row) => (
                      <tr key={row.id}>
                        <td data-label="Title"><strong className="ann-title-cell">{row.title}</strong>
                          <span className={`ann-state ann-state--${row.state}`}>{stateLabel(row.state)}</span></td>
                        <td data-label="Target Audience">{row.audienceLabel}</td>
                        <td className="ann-nowrap" data-label="Publish Date">{formatDay(row.publishDate)}</td>
                        <td className="ann-nowrap" data-label="Expiry Date">{formatDay(row.expiryDate)}</td>
                        <td data-label="Action">
                          <div className="ann-row-actions">
                            <button type="button" className="ann-link" disabled={rowBusy === row.id} onClick={() => startEdit(row)} aria-label={`Edit ${row.title}`}><Pencil size={13} aria-hidden="true" /> Edit</button>
                            <button type="button" className="ann-link" disabled={rowBusy === row.id} onClick={() => startView(row)} aria-label={`View ${row.title}`}><Eye size={13} aria-hidden="true" /> View</button>
                            <button type="button" className="ann-link ann-link--danger" disabled={rowBusy === row.id} onClick={() => { setDeleteError(""); setToDelete(row); }} aria-label={`Delete ${row.title}`}><Trash2 size={13} aria-hidden="true" /> Delete</button>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            <Pager pagination={list.pagination} onPage={setPage} disabled={listLoading} />
          </section>

          <section className="admin-panel" aria-labelledby="ann-history-title">
            <h2 id="ann-history-title" className="ann-heading">Notification History</h2>
            {historyError && <Alert title="Notification history">{historyError}</Alert>}
            {historyLoading && historyRows.length === 0 ? (
              <p className="admin-empty" role="status">Loading history…</p>
            ) : historyRows.length === 0 && !historyError ? (
              <p className="admin-empty">No announcement activity has been recorded yet.</p>
            ) : historyRows.length > 0 && (
              <div className="admin-table-wrap" aria-busy={historyLoading}>
                <table className="admin-table ann-table">
                  <caption className="visually-hidden">Announcement history</caption>
                  <thead><tr><th scope="col">Date</th><th scope="col">Event</th><th scope="col">Sent To</th></tr></thead>
                  <tbody>
                    {historyRows.map((item) => (
                      <tr key={item.id}>
                        <td className="ann-nowrap" data-label="Date">{formatWhen(item.date)}</td>
                        <td data-label="Event"><strong>{item.title}</strong><span className="admin-table__sub">{item.eventLabel}{item.actor ? ` · ${item.actor}` : ""}</span></td>
                        <td data-label="Sent To">{item.sentTo}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            <Pager pagination={history.pagination} onPage={setHistoryPage} disabled={historyLoading} />
          </section>
        </div>
      </div>

      <DetailsDialog announcement={viewing} onClose={() => setViewing(null)} />
      <ConfirmDialog
        open={Boolean(toDelete)}
        title="Delete this announcement?"
        message={toDelete ? `“${toDelete.title}” will be removed from the public portal and from this list. The action stays in the history.` : ""}
        error={deleteError}
        busy={deleting}
        confirmLabel="Delete"
        busyLabel="Deleting…"
        cancelLabel="Keep it"
        onConfirm={confirmDelete}
        onCancel={() => { if (!deleting) setToDelete(null); }}
      />
    </section>
  );
}
