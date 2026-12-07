import { useCallback, useEffect, useRef, useState } from "react";
import { Search, X } from "lucide-react";
import Button from "../ui/Button";
import Alert from "../ui/Alert";
import { managerService } from "../../services/managerService";
import { priorityLabel, statusLabel } from "../../utils/grievanceRules";
import {
  EMPTY_ASSIGNMENT_FORM, REMARKS_MAX, casesLabel, officerOptionLabel, validateAssignmentForm,
} from "../../utils/officerWork";

const PAGE_SIZE = 5;

const COPY = {
  assign: {
    title: "Assign Grievance to Officer",
    intro: "Pick an open grievance of your department that has no officer yet, then choose an active officer.",
    listLabel: "Grievances waiting for an officer",
    empty: "No open grievance in your department is waiting for an officer.",
    review: "Review Assignment",
    confirm: "Confirm Assignment",
    confirming: "Assigning…",
    remarksLabel: "Assignment remarks (optional)",
  },
  reassign: {
    title: "Reassign Work",
    intro: "Pick a grievance that already has an officer, then choose a replacement from your department. Remarks are required.",
    listLabel: "Grievances currently with an officer",
    empty: "No open grievance in your department is currently assigned to an officer.",
    review: "Review Reassignment",
    confirm: "Confirm Reassignment",
    confirming: "Reassigning…",
    remarksLabel: "Reassignment remarks (required)",
  },
};

const formatDate = (value) =>
  value ? new Date(value).toLocaleDateString(undefined, { day: "2-digit", month: "short", year: "numeric" }) : "—";

// One dialog for both actions (mode "assign" | "reassign"). Steps: 1) choose grievance + officer + remarks,
// 2) review, then confirm. The server checks everything again; the manager's department is never sent from here.
export default function OfficerWorkDialog({ mode, onClose, onDone }) {
  const reassign = mode === "reassign";
  const copy = COPY[mode];
  const ref = useRef(null);

  const [step, setStep] = useState("select");
  const [searchDraft, setSearchDraft] = useState("");
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(1);
  const [grievances, setGrievances] = useState([]);
  const [pagination, setPagination] = useState(null);
  const [listLoading, setListLoading] = useState(true);
  const [listError, setListError] = useState("");

  const [officers, setOfficers] = useState([]);
  const [officersLoading, setOfficersLoading] = useState(true);
  const [officersError, setOfficersError] = useState("");

  const [selected, setSelected] = useState(null);
  const [form, setForm] = useState(EMPTY_ASSIGNMENT_FORM);
  const [errors, setErrors] = useState({});
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState("");

  useEffect(() => {
    const dialog = ref.current;
    if (dialog && !dialog.open) dialog.showModal();
  }, []);

  const loadGrievances = useCallback(async () => {
    setListLoading(true);
    setListError("");
    try {
      const load = reassign ? managerService.assignedGrievances : managerService.eligibleGrievances;
      const result = await load({ search, page, limit: PAGE_SIZE });
      setGrievances(result.grievances || []);
      setPagination(result.pagination || null);
    } catch (error) {
      setListError(error.message || "Could not load grievances.");
    } finally {
      setListLoading(false);
    }
  }, [reassign, search, page]);

  const loadOfficers = useCallback(async () => {
    setOfficersLoading(true);
    setOfficersError("");
    try {
      const result = await managerService.assignableOfficers();
      setOfficers(result.officers || []);
    } catch (error) {
      setOfficersError(error.message || "Could not load officers.");
    } finally {
      setOfficersLoading(false);
    }
  }, []);

  useEffect(() => { loadGrievances(); }, [loadGrievances]);
  useEffect(() => { loadOfficers(); }, [loadOfficers]);

  const currentOfficerId = selected?.currentOfficer?.id || "";
  const chosenOfficer = officers.find((item) => item.id === form.officerId) || null;

  function submitSearch(event) {
    event.preventDefault();
    setPage(1);
    setSearch(searchDraft.trim());
  }

  function chooseGrievance(grievance) {
    setSelected(grievance);
    setForm((current) => ({ ...current, grievanceId: grievance.id, officerId: current.officerId === grievance.currentOfficer?.id ? "" : current.officerId }));
    setErrors((current) => ({ ...current, grievanceId: undefined }));
    setSubmitError("");
  }

  function goToReview(event) {
    event.preventDefault();
    const found = validateAssignmentForm(form, { reassign, currentOfficerId });
    setErrors(found);
    if (Object.keys(found).length) return;
    setSubmitError("");
    setStep("review");
  }

  async function confirm() {
    setSubmitting(true);
    setSubmitError("");
    try {
      const payload = { grievanceId: form.grievanceId, officerId: form.officerId, remarks: form.remarks.trim() };
      const result = reassign ? await managerService.reassignGrievance(payload) : await managerService.assignGrievance(payload);
      onDone(result.message || (reassign ? "Grievance reassigned." : "Grievance assigned."));
    } catch (error) {
      setSubmitError(error.message || "Could not save the assignment.");
      // Someone else may have changed it (or the officer went inactive): go back and reload the lists.
      setStep("select");
      setSelected(null);
      setForm((current) => ({ ...current, grievanceId: "" }));
      loadGrievances();
      loadOfficers();
    } finally {
      setSubmitting(false);
    }
  }

  const totalPages = pagination?.totalPages || 1;

  return (
    <dialog
      ref={ref}
      className="mo-dialog mo-dialog--wide"
      aria-labelledby="mo-work-title"
      onCancel={(event) => {
        event.preventDefault();
        if (!submitting) onClose();
      }}
      onClose={onClose}
    >
      <div className="mo-dialog__head">
        <h2 id="mo-work-title">{copy.title}</h2>
        <button type="button" className="mo-dialog__close" onClick={onClose} disabled={submitting} aria-label={`Close ${copy.title}`}>
          <X size={18} aria-hidden="true" />
        </button>
      </div>

      {submitError && (
        <Alert title={reassign ? "Reassignment not saved" : "Assignment not saved"}>{submitError}</Alert>
      )}

      {step === "select" ? (
        <form onSubmit={goToReview} noValidate>
          <p className="mo-dialog__intro">{copy.intro}</p>

          <fieldset className="mo-fieldset">
            <legend>1. {copy.listLabel}</legend>
            <div className="manager-search-row">
              <div className="manager-search-row__input-wrap">
                <Search size={17} aria-hidden="true" />
                <label className="visually-hidden" htmlFor="mo-grievance-search">Search by reference number or title</label>
                <input
                  id="mo-grievance-search"
                  type="search"
                  placeholder="Search by reference number or title…"
                  value={searchDraft}
                  maxLength={100}
                  onChange={(event) => setSearchDraft(event.target.value)}
                  onKeyDown={(event) => { if (event.key === "Enter") submitSearch(event); }}
                />
              </div>
              <Button type="button" onClick={submitSearch}>Search</Button>
            </div>

            {listError ? (
              <Alert title="Could not load grievances">
                <div className="manager-error-row">
                  <span>{listError}</span>
                  <button type="button" className="manager-link-btn" onClick={loadGrievances}>Try again</button>
                </div>
              </Alert>
            ) : listLoading ? (
              <p className="manager-empty" role="status">Loading grievances…</p>
            ) : grievances.length ? (
              <>
                <ul className="mo-pick-list" role="radiogroup" aria-label={copy.listLabel}>
                  {grievances.map((item) => (
                    <li key={item.id}>
                      <label className={`mo-pick ${selected?.id === item.id ? "is-selected" : ""}`}>
                        <input
                          type="radio"
                          name="mo-grievance"
                          checked={selected?.id === item.id}
                          onChange={() => chooseGrievance(item)}
                        />
                        <span className="mo-pick__body">
                          <strong>{item.referenceNumber}</strong> — {item.title}
                          <small>
                            {item.category} · {priorityLabel(item.priority)} priority · {statusLabel(item.status)} · Submitted {formatDate(item.createdAt)}
                            {reassign && item.currentOfficer ? ` · With ${item.currentOfficer.officerId} (${item.currentOfficer.name})` : ""}
                          </small>
                          {reassign && item.officerLeftDepartment && (
                            <small className="mo-pick__warn">This officer is no longer in your department. Please reassign.</small>
                          )}
                        </span>
                      </label>
                    </li>
                  ))}
                </ul>
                {pagination && pagination.totalPages > 1 && (
                  <div className="mo-pager">
                    <span>Page {pagination.page} of {totalPages} ({pagination.total} grievance{pagination.total === 1 ? "" : "s"})</span>
                    <Button type="button" variant="secondary" disabled={page <= 1} onClick={() => setPage(page - 1)}>Previous</Button>
                    <Button type="button" variant="secondary" disabled={page >= totalPages} onClick={() => setPage(page + 1)}>Next</Button>
                  </div>
                )}
              </>
            ) : (
              <p className="manager-empty">{search ? "No grievance matches your search." : copy.empty}</p>
            )}
            {errors.grievanceId && <p className="field__error" role="alert">{errors.grievanceId}</p>}
          </fieldset>

          {selected && (
            <section className="mo-selected" aria-label="Selected grievance">
              <h3>Selected grievance</h3>
              <p><strong>{selected.referenceNumber}</strong> — {selected.title}</p>
              <p className="mo-selected__meta">
                Citizen: {selected.citizenName || "—"} · {selected.category} · {priorityLabel(selected.priority)} priority · {statusLabel(selected.status)}
              </p>
              {selected.description && <p className="mo-selected__desc">{selected.description}</p>}
              {reassign && selected.currentOfficer && (
                <p className="mo-selected__meta">Current officer: <strong>{selected.currentOfficer.officerId} — {selected.currentOfficer.name}</strong>{selected.currentOfficer.status === "inactive" ? " (inactive)" : ""}</p>
              )}
            </section>
          )}

          <fieldset className="mo-fieldset">
            <legend>2. {reassign ? "Replacement officer" : "Officer"}</legend>
            {officersError ? (
              <Alert title="Could not load officers">
                <div className="manager-error-row">
                  <span>{officersError}</span>
                  <button type="button" className="manager-link-btn" onClick={loadOfficers}>Try again</button>
                </div>
              </Alert>
            ) : officersLoading ? (
              <p className="manager-empty" role="status">Loading officers…</p>
            ) : officers.length ? (
              <div className={`field ${errors.officerId ? "field--invalid" : ""}`}>
                <label className="field__label" htmlFor="mo-officer">Active officers in your department</label>
                <select
                  id="mo-officer"
                  className="field__input"
                  value={form.officerId}
                  aria-invalid={errors.officerId ? "true" : undefined}
                  onChange={(event) => { setForm({ ...form, officerId: event.target.value }); setErrors({ ...errors, officerId: undefined }); }}
                >
                  <option value="">Select an officer</option>
                  {officers.map((item) => (
                    <option key={item.id} value={item.id} disabled={reassign && item.id === currentOfficerId}>
                      {officerOptionLabel(item)}{reassign && item.id === currentOfficerId ? " (current officer)" : ""}
                    </option>
                  ))}
                </select>
                {errors.officerId && <p className="field__error" role="alert">{errors.officerId}</p>}
                {chosenOfficer && (
                  <p className="field__hint mo-workload-hint" role="status">
                    {chosenOfficer.name} currently has {casesLabel(chosenOfficer.activeCases)} and {chosenOfficer.completedCases} completed.
                  </p>
                )}
              </div>
            ) : (
              <p className="manager-empty">Your department has no active officer. Ask an administrator to add or activate one.</p>
            )}
          </fieldset>

          <div className={`field ${errors.remarks ? "field--invalid" : ""}`}>
            <label className="field__label" htmlFor="mo-remarks">{copy.remarksLabel}</label>
            <textarea
              id="mo-remarks"
              className="field__input mo-textarea"
              rows={3}
              maxLength={REMARKS_MAX}
              value={form.remarks}
              aria-invalid={errors.remarks ? "true" : undefined}
              onChange={(event) => { setForm({ ...form, remarks: event.target.value }); setErrors({ ...errors, remarks: undefined }); }}
            />
            <p className="field__hint">{form.remarks.length}/{REMARKS_MAX}</p>
            {errors.remarks && <p className="field__error" role="alert">{errors.remarks}</p>}
          </div>

          <div className="mo-dialog__actions">
            <Button type="submit" disabled={!officers.length}>{copy.review}</Button>
            <Button type="button" variant="secondary" onClick={onClose}>Cancel</Button>
          </div>
        </form>
      ) : (
        <div>
          <h3 className="mo-dialog__sub">Review {reassign ? "reassignment" : "assignment"}</h3>
          <dl className="mo-details">
            <div><dt>Grievance</dt><dd>{selected.referenceNumber} — {selected.title}</dd></div>
            {reassign && (
              <div><dt>Current officer</dt><dd>{selected.currentOfficer ? `${selected.currentOfficer.officerId} — ${selected.currentOfficer.name}` : "—"}</dd></div>
            )}
            <div><dt>{reassign ? "Replacement officer" : "Officer"}</dt><dd>{chosenOfficer ? `${chosenOfficer.officerId} — ${chosenOfficer.name} (${chosenOfficer.designation})` : "—"}</dd></div>
            <div><dt>Officer's workload</dt><dd>{chosenOfficer ? `${casesLabel(chosenOfficer.activeCases)} now` : "—"}</dd></div>
            <div><dt>Remarks</dt><dd>{form.remarks.trim() || "—"}</dd></div>
          </dl>
          <p className="mo-dialog__intro">The grievance status does not change. This action is recorded in the assignment history.</p>
          <div className="mo-dialog__actions">
            <Button type="button" loading={submitting} loadingText={copy.confirming} onClick={confirm}>{copy.confirm}</Button>
            <Button type="button" variant="secondary" disabled={submitting} onClick={() => setStep("select")}>Back</Button>
          </div>
        </div>
      )}
    </dialog>
  );
}
