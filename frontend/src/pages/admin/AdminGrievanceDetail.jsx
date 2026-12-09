import { useCallback, useEffect, useRef, useState } from "react";
import { ArrowLeft } from "lucide-react";
import AttachmentsPanel from "../../components/AttachmentsPanel";
import Alert from "../../components/ui/Alert";
import Button from "../../components/ui/Button";
import ConfirmDialog from "../../components/grievance/ConfirmDialog";
import { useAuth } from "../../context/AuthContext";
import { adminService } from "../../services/adminService";
import {
  ASSIGNABLE_STATUSES,
  PRIORITIES,
  canAttachFiles,
  PRIORITY_EDITABLE_STATUSES,
  priorityLabel,
  remarksRequired,
  statusLabel,
  displayStatus,
  statusSlug,
} from "../../utils/grievanceRules";

const formatDate = (value) => (value ? new Date(value).toLocaleString() : "—");

// The incident date is saved as plain text ("2026-11-20"); show it as a date when it looks like one.
function formatIncidentDate(value) {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(value || "").trim());
  if (!match) return value;
  return new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3])).toLocaleDateString(undefined, { dateStyle: "medium" });
}

const hasText = (value) => value !== undefined && value !== null && String(value).trim() !== "";
const titleCase = (value) => String(value || "").replace(/\b\w/g, (letter) => letter.toUpperCase());

// One label/value row. A missing value shows "Not provided" instead of blank, "undefined" or "null".
function Field({ label, value }) {
  return (
    <div>
      <dt>{label}</dt>
      <dd>{hasText(value) ? String(value).trim() : <span className="admin-detail__missing">Not provided</span>}</dd>
    </div>
  );
}

// The citizen's saved address, put together from the profile fields that exist.
function profileAddress(address) {
  if (!address || typeof address !== "object") return "";
  return [address.line, address.landmark, address.villageOrWard, address.cityOrTaluka, address.district, address.state, address.pinCode]
    .filter(hasText)
    .join(", ");
}

const hasCoordinates = (location) => Number.isFinite(location?.latitude) && Number.isFinite(location?.longitude);

// Status moves that need an "are you sure?" box before anything is sent. The wording is fixed by the product owner.
// Other moves (for example "Mark as under review") are routine and go straight through.
function statusConfirmation(from, to) {
  if (to === "rejected") {
    return {
      title: "Reject grievance?",
      message: "Are you sure you want to reject this grievance? This action will update its status and may notify the citizen.",
      confirmLabel: "Yes, reject",
    };
  }
  if (to === "closed") {
    return {
      title: "Close grievance?",
      message: "Are you sure you want to close this grievance? Please confirm that the matter has been appropriately addressed.",
      confirmLabel: "Yes, close",
    };
  }
  if (from === "resolved" && to === "in_progress") {
    return {
      title: "Reopen grievance?",
      message: "Are you sure you want to reopen this grievance for further action? It will return to In Progress.",
      confirmLabel: "Yes, reopen",
    };
  }
  return null;
}

// The text on each status button. The same target status can mean different things
// (e.g. "in progress" from "resolved" means "send it back"), so we look at where it comes from too.
function statusAction(from, to) {
  if (from === "resolved" && to === "in_progress") return { label: "Send back for more work", variant: "secondary" };
  if (to === "under_review") return { label: "Mark as under review", variant: "primary" };
  if (to === "rejected") return { label: "Reject grievance", variant: "secondary" };
  if (to === "closed") return { label: "Close grievance", variant: "primary" };
  return { label: `Change to ${statusLabel(to)}`, variant: "primary" };
}

function historyTitle(item) {
  if (item.action === "department_assigned") return "Department assignment";
  if (item.action === "priority_changed") return "Priority changed";
  return statusLabel(item.newStatus);
}

export default function AdminGrievanceDetail({ id, departments = [], onBack, onChanged }) {
  const { user } = useAuth();
  const [result, setResult] = useState(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(""); // which action is saving right now ("" = none)
  const [errorMessage, setErrorMessage] = useState("");
  const [notice, setNotice] = useState("");

  const [statusRemarks, setStatusRemarks] = useState("");
  const [priorityChoice, setPriorityChoice] = useState(""); // "" = keep the current priority
  const [priorityRemarks, setPriorityRemarks] = useState("");
  const [assignDepartmentId, setAssignDepartmentId] = useState("");
  const [assignRemarks, setAssignRemarks] = useState("");

  // The action waiting for the admin's "yes" (null = no box open) and any error from sending it.
  const [pending, setPending] = useState(null);
  const [dialogError, setDialogError] = useState("");
  // A ref (not state) so that two quick clicks can never start the same request twice.
  const inFlight = useRef(false);
  const noticeRef = useRef(null);

  const load = useCallback(async () => {
    try {
      const [grievanceResult, escalationResult] = await Promise.all([
        adminService.grievance(id),
        adminService.grievanceEscalations(id),
      ]);
      setResult({ ...grievanceResult, escalations: escalationResult.items || [] });
      setErrorMessage("");
    } catch (error) {
      setErrorMessage(error.message || "Could not load this grievance.");
    } finally {
      setLoading(false);
    }
  }, [id]);

  useEffect(() => {
    setLoading(true);
    load();
  }, [load]);

  // The buttons are lower on the page than the message, so bring the success message into view.
  useEffect(() => {
    if (notice) noticeRef.current?.scrollIntoView({ block: "nearest", behavior: "smooth" });
  }, [notice]);

  const grievance = result?.grievance;
  const history = result?.history || [];
  const allowedTransitions = result?.allowedTransitions || [];

  // Sends one change, then reloads the grievance (so details, history and buttons are fresh)
  // and tells the dashboard to refresh its counts.
  //   action = { key, run, successMessage, reset }   viaDialog = the error belongs inside the confirmation box
  async function submitAction(action, viaDialog) {
    if (!action || inFlight.current) return; // one request at a time
    inFlight.current = true;
    setBusy(action.key);
    setErrorMessage("");
    setNotice("");
    setDialogError("");
    try {
      await action.run();
    } catch (error) {
      // The grievance may have been changed by someone else meanwhile, so refresh it before showing the error.
      await load();
      const message = error.message || "That change could not be saved.";
      if (viaDialog) setDialogError(message);
      else setErrorMessage(message);
      inFlight.current = false;
      setBusy("");
      return;
    }
    setPending(null);
    action.reset?.();
    setNotice(action.successMessage);
    try {
      await load();
      await onChanged?.();
    } finally {
      inFlight.current = false;
      setBusy("");
    }
  }

  function closeDialog() {
    if (inFlight.current) return; // cannot cancel a request that is already being sent
    setPending(null);
    setDialogError("");
  }

  // Opens the confirmation box. Nothing is sent until the admin presses the confirm button inside it.
  function askToConfirm(action) {
    if (inFlight.current) return;
    setDialogError("");
    setErrorMessage("");
    setNotice("");
    setPending(action);
  }

  function changeStatus(next) {
    const remarks = statusRemarks.trim();
    if (remarksRequired(grievance.status, next) && !remarks) {
      setErrorMessage("Please write remarks before rejecting a grievance or sending it back for more work.");
      return;
    }
    const action = {
      key: `status:${next}`,
      run: () => adminService.updateGrievanceStatus(id, { status: next, ...(remarks ? { remarks } : {}) }),
      successMessage: `Status changed to ${statusLabel(next)}.`,
      reset: () => setStatusRemarks(""),
    };
    const confirmation = statusConfirmation(grievance.status, next);
    if (!confirmation) {
      submitAction(action, false);
      return;
    }
    askToConfirm({
      ...action,
      ...confirmation,
      details: [
        ["Current status", titleCase(statusLabel(grievance.status))],
        ["New status", titleCase(statusLabel(next))],
        ["Remarks", remarks || "No remarks entered"],
      ],
    });
  }

  function changePriority() {
    const remarks = priorityRemarks.trim();
    const newPriority = priorityChoice;
    askToConfirm({
      key: "priority",
      title: "Change priority?",
      message: "Are you sure you want to change the priority of this grievance?",
      confirmLabel: "Yes, change priority",
      details: [
        ["Current priority", priorityLabel(grievance.priority)],
        ["New priority", priorityLabel(newPriority)],
        ["Reason", remarks || "No reason entered"],
      ],
      run: () => adminService.updateGrievancePriority(id, { priority: newPriority, ...(remarks ? { remarks } : {}) }),
      successMessage: `Priority changed to ${priorityLabel(newPriority)}.`,
      reset: () => {
        setPriorityChoice("");
        setPriorityRemarks("");
      },
    });
  }

  function assignDepartment() {
    const isReassignment = Boolean(grievance.departmentId);
    const remarks = assignRemarks.trim();
    const newDepartmentId = assignDepartmentId;
    if (!newDepartmentId) {
      setErrorMessage("Select a department first.");
      return;
    }
    if (isReassignment && !remarks) {
      setErrorMessage("A reason is required when reassigning a grievance.");
      return;
    }
    const newDepartment = departments.find((department) => String(department._id) === String(newDepartmentId));
    askToConfirm({
      key: "assign",
      title: isReassignment ? "Reassign department?" : "Assign department?",
      message: isReassignment
        ? "Are you sure you want to reassign this grievance to the selected department?"
        : "Are you sure you want to assign this grievance to the selected department?",
      confirmLabel: isReassignment ? "Yes, reassign" : "Yes, assign",
      details: [
        ["Current department", grievance.departmentId?.name || "Not assigned yet"],
        ["New department", newDepartment?.name || "Selected department"],
        [isReassignment ? "Reassignment remarks" : "Remarks", remarks || "No remarks entered"],
      ],
      note: "The grievance status will be set to Assigned and the managers of the new department will be notified.",
      run: () => adminService.assignGrievance(id, { departmentId: newDepartmentId, ...(remarks ? { remarks } : {}) }),
      successMessage: isReassignment ? "Grievance reassigned." : "Grievance assigned.",
      reset: () => {
        setAssignDepartmentId("");
        setAssignRemarks("");
      },
    });
  }

  const backButton = (
    <Button type="button" variant="secondary" onClick={onBack}>
      <ArrowLeft size={16} aria-hidden="true" /> Back to grievances
    </Button>
  );

  if (loading) {
    return (
      <section className="admin-module" aria-busy="true">
        <div className="admin-panel"><p className="admin-empty" role="status">Loading grievance…</p></div>
      </section>
    );
  }

  if (!grievance) {
    return (
      <section className="admin-module">
        {errorMessage && <Alert title="Grievance unavailable">{errorMessage}</Alert>}
        <div className="admin-form-actions">{backButton}</div>
      </section>
    );
  }

  const currentDepartmentId = String(grievance.departmentId?._id || grievance.departmentId || "");
  const isReassignment = Boolean(currentDepartmentId);
  const canAssign = ASSIGNABLE_STATUSES.includes(grievance.status);
  const canChangePriority = PRIORITY_EDITABLE_STATUSES.includes(grievance.status);
  const departmentChoices = departments.filter(
    (department) => department.isActive !== false && String(department._id) !== currentDepartmentId
  );
  const selectedPriority = priorityChoice || grievance.priority;
  const citizen = grievance.citizenId || {};
  const details = grievance.categoryDetails || {};
  const incident = grievance.incidentLocation || {};
  const place = grievance.location || {};
  const submission = grievance.submissionDetails || {};
  const declarations = grievance.declarations;
  const attachmentsOpen = canAttachFiles(grievance.status);
  const uploadBlockedReason = attachmentsOpen
    ? ""
    : `New files cannot be added to a ${statusLabel(grievance.status)} grievance. Uploads are accepted only while it is Submitted, Under Review, Assigned or In Progress. Existing files can still be viewed.`;

  return (
    <section className="admin-module" aria-labelledby="admin-detail-title">
      <header className="admin-module__header">
        <div>
          <p className="admin-eyebrow">{grievance.referenceNumber}</p>
          <h1 className="admin-module__title" id="admin-detail-title">{grievance.title}</h1>
          <div className="admin-detail__badges">
            <span className={`admin-status admin-status--${statusSlug(displayStatus(grievance))}`}>{statusLabel(displayStatus(grievance))}</span>
            <span className={`admin-priority admin-priority--${grievance.priority}`}>{priorityLabel(grievance.priority)} priority</span>
          </div>
        </div>
        {backButton}
      </header>

      {errorMessage && <Alert title="Grievance management">{errorMessage}</Alert>}
      {notice && <p className="admin-notice" role="status" ref={noticeRef}>{notice}</p>}

      <div className="admin-detail__grid">
        <div className="admin-detail__stack">
          <section className="admin-panel" aria-labelledby="admin-detail-citizen-title">
            <h2 id="admin-detail-citizen-title">1. Citizen information</h2>
            <dl className="admin-detail-list">
              <Field label="Citizen name" value={citizen.name} />
              <Field label="Email address" value={citizen.email} />
              <Field label="Mobile number" value={citizen.contactNumber} />
              <Field label="Residential address" value={profileAddress(citizen.address)} />
            </dl>
          </section>

          <section className="admin-panel" aria-labelledby="admin-detail-info-title">
            <h2 id="admin-detail-info-title">2. Grievance information</h2>
            <dl className="admin-detail-list">
              <Field label="Reference number" value={grievance.referenceNumber} />
              <Field label="Grievance title" value={grievance.title} />
              <Field label="Category" value={grievance.category} />
              <Field label="Subcategory" value={details.subcategory} />
              {hasText(details.otherDetails) && <Field label="Other category details" value={details.otherDetails} />}
              <Field label="Nature of grievance" value={details.natureOfGrievance} />
              <Field label="Incident date" value={hasText(details.incidentDate) ? formatIncidentDate(details.incidentDate) : ""} />
              <Field label="Suggested department" value={grievance.requestedDepartmentId?.name} />
              <Field label="Assigned department" value={grievance.departmentId?.name || "Not assigned yet"} />
              <Field label="Current status" value={titleCase(statusLabel(displayStatus(grievance)))} />
              <Field label="Priority" value={priorityLabel(grievance.priority)} />
              <Field label="Submission date" value={formatDate(grievance.createdAt)} />
              <Field label="Last updated" value={formatDate(grievance.updatedAt)} />
              {grievance.resolvedAt && <Field label="Resolved on" value={formatDate(grievance.resolvedAt)} />}
            </dl>
          </section>

          <section className="admin-panel" aria-labelledby="admin-detail-location-title">
            <h2 id="admin-detail-location-title">3. Incident location</h2>
            <dl className="admin-detail-list">
              <Field label="District" value={incident.district} />
              <Field label="City / Taluka" value={incident.cityOrTaluka || place.city} />
              <Field label="Village / Ward" value={incident.villageOrWard} />
              <Field label="Area / Locality" value={incident.locality} />
              <Field label="Complete incident address" value={place.address} />
              <Field label="State" value={place.state} />
              <Field label="Pincode" value={place.postalCode} />
              <Field label="Landmark" value={incident.landmark} />
              <Field label="Location type" value={incident.locationType} />
              <Field label="Additional location details" value={incident.additionalDetails} />
              {hasCoordinates(place) && <Field label="Latitude / Longitude" value={`${place.latitude}, ${place.longitude}`} />}
            </dl>
          </section>

          <section className="admin-panel" aria-labelledby="admin-detail-description-title">
            <h2 id="admin-detail-description-title">4. Grievance description</h2>
            <h3 className="admin-detail__label">Detailed description</h3>
            <p className="admin-detail__description">{grievance.description}</p>
            <h3 className="admin-detail__label">Expected resolution</h3>
            {hasText(submission.expectedResolution)
              ? <p className="admin-detail__description">{submission.expectedResolution}</p>
              : <p className="admin-detail__missing">Not provided</p>}
            <h3 className="admin-detail__label">Additional remarks</h3>
            {hasText(submission.additionalRemarks)
              ? <p className="admin-detail__description">{submission.additionalRemarks}</p>
              : <p className="admin-detail__missing">Not provided</p>}
          </section>

          <section className="admin-panel admin-evidence" aria-labelledby="admin-detail-evidence-title">
            <h2 id="admin-detail-evidence-title">5. Supporting evidence</h2>
            <h3 className="admin-detail__label">Evidence description</h3>
            {hasText(submission.evidenceDescription)
              ? <p className="admin-detail__description">{submission.evidenceDescription}</p>
              : <p className="admin-detail__missing">Not provided</p>}
            <AttachmentsPanel
              grievanceId={grievance._id}
              canUpload
              uploadBlockedReason={uploadBlockedReason}
              canDeleteAny
              currentUserId={user?.id}
              userRole={user?.role}
              grievanceStatus={grievance.status}
              detailedView
            />
          </section>

          <section className="admin-panel" aria-labelledby="admin-detail-declaration-title">
            <h2 id="admin-detail-declaration-title">6. Declaration details</h2>
            {declarations ? (
              <dl className="admin-detail-list">
                <Field label="Information is true and accurate" value={declarations.truth ? "Declared by the citizen" : "Not declared"} />
                <Field label="Reviewed and consented to forwarding" value={declarations.review ? "Confirmed by the citizen" : "Not confirmed"} />
                <Field label="Recorded on" value={declarations.recordedAt ? formatDate(declarations.recordedAt) : ""} />
              </dl>
            ) : (
              <p className="admin-detail__missing">No declaration was recorded for this grievance.</p>
            )}
          </section>

          <section className="admin-panel" aria-labelledby="admin-detail-history-title">
            <h2 id="admin-detail-history-title">7. Grievance history</h2>
            {history.length ? (
              <ol className="admin-timeline">
                {history.map((item) => (
                  <li key={item._id}>
                    <span className="admin-timeline__dot" aria-hidden="true" />
                    <div>
                      <strong>{historyTitle(item)}</strong>
                      {item.action === "priority_changed" ? (
                        <p>{item.details || "Priority updated."}</p>
                      ) : (
                        <p>Previous status: {item.oldStatus && item.oldStatus !== "new" ? titleCase(statusLabel(item.oldStatus)) : "—"}{" → "}New status: {titleCase(statusLabel(item.newStatus))}</p>
                      )}
                      {item.details && <p>{item.details}</p>}
                      {item.remarks && <p className="admin-timeline__remarks">Remarks: {item.remarks}</p>}
                      <small>Changed by {item.changedBy?.name || "Portal user"}{item.changedBy?.role ? ` (${item.changedBy.role})` : ""} · {formatDate(item.createdAt)}</small>
                    </div>
                  </li>
                ))}
              </ol>
            ) : <p className="admin-empty">No updates have been recorded yet.</p>}
          </section>

          <section className="admin-panel" aria-labelledby="admin-escalation-history-title">
            <h2 id="admin-escalation-history-title">Escalation history</h2>
            {result?.escalations?.length ? <ol className="admin-timeline">{result.escalations.map((item) => <li key={item.id}><span className="admin-timeline__dot" aria-hidden="true" /><div><strong>{item.department}</strong><p>{item.remarks}</p><small>Escalated by {item.escalatedBy} · {formatDate(item.escalatedAt)} · {statusLabel(item.status || item.statusAtEscalation || "")}</small></div></li>)}</ol> : <p className="admin-empty">No escalation history for this grievance.</p>}
          </section>
        </div>

        <div className="admin-detail__stack">
          <section className="admin-panel" aria-labelledby="admin-detail-status-title">
            <h2 id="admin-detail-status-title">Update status</h2>
            {allowedTransitions.length ? (
              <div className="admin-action-form">
                <label className="admin-textarea-field" htmlFor="status-remarks">
                  <span>Remarks</span>
                  <textarea id="status-remarks" rows={3} maxLength={500} value={statusRemarks}
                    onChange={(event) => setStatusRemarks(event.target.value)}
                    placeholder="Required to reject, or to send a resolved grievance back." />
                </label>
                <div className="admin-form-actions">
                  {allowedTransitions.map((next) => {
                    const { label, variant } = statusAction(grievance.status, next);
                    return (
                      <Button key={next} type="button" variant={variant} loading={busy === `status:${next}`}
                        loadingText="Saving…" disabled={Boolean(busy)} onClick={() => changeStatus(next)}>
                        {label}
                      </Button>
                    );
                  })}
                </div>
              </div>
            ) : (
              <p className="admin-detail__hint">
                {grievance.status === "assigned" || grievance.status === "in_progress"
                  ? "The department manager moves this grievance forward from here, so there is nothing for the admin to change."
                  : `No status changes are possible for a ${statusLabel(grievance.status)} grievance.`}
              </p>
            )}
          </section>

          <section className="admin-panel" aria-labelledby="admin-detail-priority-title">
            <h2 id="admin-detail-priority-title">Priority</h2>
            {canChangePriority ? (
              <div className="admin-action-form">
                <label className="admin-native-field" htmlFor="priority-select">
                  <span>Priority level</span>
                  <select id="priority-select" value={selectedPriority} onChange={(event) => setPriorityChoice(event.target.value)}>
                    {PRIORITIES.map((value) => <option key={value} value={value}>{priorityLabel(value)}</option>)}
                  </select>
                </label>
                <label className="admin-native-field" htmlFor="priority-remarks">
                  <span>Reason (optional)</span>
                  <input id="priority-remarks" value={priorityRemarks} maxLength={500}
                    onChange={(event) => setPriorityRemarks(event.target.value)} />
                </label>
                <div className="admin-form-actions">
                  <Button type="button" loading={busy === "priority"} loadingText="Saving…"
                    disabled={Boolean(busy) || selectedPriority === grievance.priority} onClick={changePriority}>
                    Update priority
                  </Button>
                </div>
                <p className="admin-detail__hint">Urgent grievances that are still open appear under Urgent Cases on the overview.</p>
              </div>
            ) : (
              <p className="admin-detail__hint">Priority can no longer be changed on a {statusLabel(grievance.status)} grievance.</p>
            )}
          </section>

          <section className="admin-panel" aria-labelledby="admin-detail-assign-title">
            <h2 id="admin-detail-assign-title">{isReassignment ? "Reassign department" : "Assign department"}</h2>
            {canAssign ? (
              <div className="admin-action-form">
                <label className="admin-native-field" htmlFor="assign-department">
                  <span>Department</span>
                  <select id="assign-department" value={assignDepartmentId} onChange={(event) => setAssignDepartmentId(event.target.value)}>
                    <option value="">Select department</option>
                    {departmentChoices.map((department) => (
                      <option key={department._id} value={department._id}>{department.name}</option>
                    ))}
                  </select>
                </label>
                {isReassignment && (
                  <label className="admin-native-field" htmlFor="assign-remarks">
                    <span>Reason for reassigning</span>
                    <input id="assign-remarks" value={assignRemarks} maxLength={500}
                      onChange={(event) => setAssignRemarks(event.target.value)} />
                  </label>
                )}
                <div className="admin-form-actions">
                  <Button type="button" loading={busy === "assign"} loadingText="Saving…"
                    disabled={Boolean(busy) || !assignDepartmentId} onClick={assignDepartment}>
                    {isReassignment ? "Reassign" : "Assign"}
                  </Button>
                </div>
              </div>
            ) : (
              <p className="admin-detail__hint">A {statusLabel(grievance.status)} grievance can no longer be assigned to a department.</p>
            )}
          </section>
        </div>
      </div>

      {/* One shared confirmation box for every important action. Nothing is sent until "confirm" is pressed. */}
      <ConfirmDialog
        open={Boolean(pending)}
        title={pending?.title}
        message={pending?.message}
        error={dialogError}
        busy={Boolean(busy)}
        confirmLabel={pending?.confirmLabel || "Confirm"}
        busyLabel="Saving…"
        cancelLabel="Cancel"
        onConfirm={() => submitAction(pending, true)}
        onCancel={closeDialog}
      >
        {pending?.details && (
          <dl className="admin-detail-list admin-confirm-details">
            {pending.details.map(([label, value]) => (
              <div key={label}><dt>{label}</dt><dd>{value}</dd></div>
            ))}
          </dl>
        )}
        {pending?.note && <p className="admin-detail__hint">{pending.note}</p>}
      </ConfirmDialog>
    </section>
  );
}
