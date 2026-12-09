import { useCallback, useEffect, useRef, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { ArrowLeft, Building2, Mail, UserRound } from "lucide-react";
import PortalLayout from "../../components/layout/PortalLayout";
import AttachmentsPanel from "../../components/AttachmentsPanel";
import Alert from "../../components/ui/Alert";
import Button from "../../components/ui/Button";
import ConfirmDialog from "../../components/grievance/ConfirmDialog";
import GrievanceEscalationHistory from "../../components/manager/GrievanceEscalationHistory";
import { useAuth } from "../../context/AuthContext";
import { managerService } from "../../services/managerService";
import {
  PRIORITIES,
  PRIORITY_EDITABLE_STATUSES,
  canAttachFiles,
  priorityLabel,
  remarksRequired,
  statusLabel,
  statusSlug,
} from "../../utils/grievanceRules";


const formatDate = (value) => (value ? new Date(value).toLocaleString() : "—");
const hasText = (value) => value !== undefined && value !== null && String(value).trim() !== "";

function formatIncidentDate(value) {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(value || "").trim());
  if (!match) return value;
  return new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3])).toLocaleDateString(undefined, {
    dateStyle: "medium",
  });
}

function DetailField({ label, value }) {
  return (
    <div>
      <dt>{label}</dt>
      <dd>{hasText(value) ? String(value).trim() : <span className="manager-detail__missing">Not provided</span>}</dd>
    </div>
  );
}

function statusActionLabel(from, to) {
  if (from === "resolved" && to === "in_progress") return { label: "Send back for more work", variant: "secondary" };
  if (to === "in_progress") return { label: "Start In Progress", variant: "primary" };
  if (to === "resolved") return { label: "Mark as Resolved", variant: "primary" };
  if (to === "closed") return { label: "Close Grievance", variant: "primary" };
  return { label: `Change to ${statusLabel(to)}`, variant: "primary" };
}

function statusConfirmation(from, to) {
  if (to === "closed") {
    return {
      title: "Close grievance?",
      message: "Are you sure you want to close this grievance? Please confirm the resolution is complete.",
      confirmLabel: "Yes, close",
    };
  }
  if (from === "resolved" && to === "in_progress") {
    return {
      title: "Reopen grievance?",
      message: "Are you sure you want to return this grievance to In Progress for further work?",
      confirmLabel: "Yes, reopen",
    };
  }
  return null;
}

export default function ManagerGrievanceDetail() {
  const { id } = useParams();
  const navigate = useNavigate();
  const { user } = useAuth();
  const [result, setResult] = useState(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState("");
  const [errorMessage, setErrorMessage] = useState("");
  const [notice, setNotice] = useState("");
  const [remarks, setRemarks] = useState(""); // for status changes only
  const [priority, setPriority] = useState("");
  const [priorityRemarks, setPriorityRemarks] = useState(""); // its own box, so a status note is never sent with a priority change
  const [pendingConfirm, setPendingConfirm] = useState(null);

  const requestRef = useRef(0); // only the newest request may change the screen
  const loadDetail = useCallback(async () => {
    const requestId = ++requestRef.current;
    setLoading(true);
    try {
      const data = await managerService.grievance(id);
      if (requestId !== requestRef.current) return;
      setResult(data);
      setPriority(data?.grievance?.priority || "medium");
      setErrorMessage("");
    } catch (error) {
      if (requestId !== requestRef.current) return;
      setErrorMessage(error.message || "Could not load grievance details.");
    } finally {
      if (requestId === requestRef.current) setLoading(false);
    }
  }, [id]);

  // Another person changed this grievance first (server answers 409): show the message, then reload the page data
  // so the buttons and values match what is now stored.
  async function handleConflict(error, fallbackMessage) {
    const message = error.message || fallbackMessage;
    if (error.status === 409) {
      await loadDetail();
      setErrorMessage(message);
      return;
    }
    setErrorMessage(message);
  }

  useEffect(() => {
    loadDetail();
  }, [loadDetail]);

  async function applyStatusChange(nextStatus) {
    const grievance = result?.grievance;
    if (!grievance || busy) return;
    if (remarksRequired(grievance.status, nextStatus) && !remarks.trim()) {
      setErrorMessage(`Remarks are required to change status to ${statusLabel(nextStatus)}.`);
      return;
    }
    setBusy(`status:${nextStatus}`);
    setErrorMessage("");
    setNotice("");
    try {
      await managerService.updateGrievanceStatus(id, {
        status: nextStatus,
        ...(remarks.trim() ? { remarks: remarks.trim() } : {}),
      });
      setRemarks("");
      setNotice(`Status updated to ${statusLabel(nextStatus)}.`);
      await loadDetail();
    } catch (error) {
      await handleConflict(error, "Could not update grievance status.");
    } finally {
      setBusy("");
      setPendingConfirm(null);
    }
  }

  function handleStatusClick(nextStatus) {
    const grievance = result?.grievance;
    if (!grievance || busy) return;
    if (remarksRequired(grievance.status, nextStatus) && !remarks.trim()) {
      setErrorMessage(`Remarks are required to change status to ${statusLabel(nextStatus)}.`);
      return;
    }
    const confirmation = statusConfirmation(grievance.status, nextStatus);
    if (confirmation) {
      setPendingConfirm({ ...confirmation, nextStatus });
    } else {
      applyStatusChange(nextStatus);
    }
  }

  async function handlePrioritySubmit(event) {
    event.preventDefault();
    const grievance = result?.grievance;
    if (!grievance || busy || priority === grievance.priority) return;
    setBusy("priority");
    setErrorMessage("");
    setNotice("");
    try {
      await managerService.updateGrievancePriority(id, {
        priority,
        ...(priorityRemarks.trim() ? { remarks: priorityRemarks.trim() } : {}),
      });
      setPriorityRemarks("");
      setNotice(`Priority updated to ${priorityLabel(priority)}.`);
      await loadDetail();
    } catch (error) {
      await handleConflict(error, "Could not update priority.");
    } finally {
      setBusy("");
    }
  }

  const grievance = result?.grievance;
  // Chronological order (oldest -> newest) for the timeline.
  const history = [...(result?.history || [])].sort(
    (a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime()
  );
  const allowedTransitions = result?.allowedTransitions || [];

  const citizenName = grievance?.citizenId?.name || grievance?.citizenSnapshot?.name;
  const citizenEmail = grievance?.citizenId?.email || grievance?.citizenSnapshot?.email;

  return (
    <PortalLayout title="Grievance Details & Review">
      <div className="manager-dashboard">
        <section className="manager-panel manager-detail" aria-labelledby="manager-detail-heading">
          <div className="manager-grievances__header">
            <div>
              <h1 className="manager-page-title" id="manager-detail-heading">
                {grievance ? grievance.title : "Grievance Details & Review"}
              </h1>
              {grievance && (
                <div className="manager-detail__header-meta">
                  <span className="manager-detail__ref-pill">
                    Reference: <strong>{grievance.referenceNumber}</strong>
                  </span>
                  <span className={`citizen-status citizen-status--${statusSlug(grievance.status)}`}>
                    {statusLabel(grievance.status)}
                  </span>
                  <span className={`manager-badge manager-badge--priority-${grievance.priority || "medium"}`}>
                    Priority: {priorityLabel(grievance.priority)}
                  </span>
                  <span>Submitted: {formatDate(grievance.createdAt)}</span>
                  <span>Last Updated: {formatDate(grievance.updatedAt)}</span>
                </div>
              )}
            </div>
            <div className="manager-grievances__header-actions">
              <Button type="button" variant="secondary" onClick={() => navigate("/manager/grievances")}>
                <ArrowLeft size={16} aria-hidden="true" /> Back to Grievance List
              </Button>
            </div>
          </div>

          {errorMessage && (
            <Alert title="Error">
              <div className="manager-error-row">
                <span>{errorMessage}</span>
                {!grievance && (
                  <button type="button" className="manager-link-btn" onClick={loadDetail}>
                    Try again
                  </button>
                )}
              </div>
            </Alert>
          )}
          {notice && <p className="citizen-notice" role="status">{notice}</p>}

          {loading && !grievance ? (
            <p className="manager-empty" role="status">Loading grievance details…</p>
          ) : grievance ? (
            <div className="manager-detail__three-col">
              {/* Left Column: Reference, Citizen Information, Supporting Documents */}
              <div className="manager-detail__col">
                <div className="manager-subpanel manager-ref-box">
                  <h3>Grievance Reference Number</h3>
                  <p className="manager-ref-box__code">{grievance.referenceNumber}</p>
                </div>

                <div className="manager-subpanel">
                  <h3>Citizen Information</h3>
                  <ul className="manager-citizen-card">
                    <li>
                      <UserRound size={16} aria-hidden="true" />
                      <span>{hasText(citizenName) ? citizenName : "Not provided"}</span>
                    </li>
                    <li>
                      <Mail size={16} aria-hidden="true" />
                      <span>{hasText(citizenEmail) ? citizenEmail : "Not provided"}</span>
                    </li>
                  </ul>
                </div>

                <div className="manager-subpanel">
                  <AttachmentsPanel
                    grievanceId={grievance._id}
                    detailedView
                    canUpload={canAttachFiles(grievance.status)}
                    uploadBlockedReason={
                      canAttachFiles(grievance.status)
                        ? ""
                        : `Attachments cannot be added or modified while status is ${statusLabel(grievance.status)}.`
                    }
                    currentUserId={user?.id}
                    userRole={user?.role}
                    grievanceStatus={grievance.status}
                  />
                </div>
              </div>

              {/* Center Column: Complete Grievance Info & Chronological Status History */}
              <div className="manager-detail__col">
                <div className="manager-subpanel">
                  <h3>Grievance Details</h3>
                  <p className="citizen-detail__description">{grievance.description}</p>

                  <h4 className="manager-detail__subheading">Classification & Dates</h4>
                  <dl className="citizen-detail-list">
                    <DetailField label="Title" value={grievance.title} />
                    <DetailField label="Category" value={grievance.category} />
                    <DetailField label="Subcategory" value={grievance.categoryDetails?.subcategory} />
                    <DetailField label="Requested Department" value={grievance.requestedDepartmentId?.name} />
                    <DetailField label="Priority" value={priorityLabel(grievance.priority)} />
                    <DetailField label="Nature of Grievance" value={grievance.categoryDetails?.natureOfGrievance} />
                    <DetailField
                      label="Incident Date"
                      value={
                        grievance.categoryDetails?.incidentDate
                          ? formatIncidentDate(grievance.categoryDetails.incidentDate)
                          : ""
                      }
                    />
                    <DetailField label="Submission Date" value={formatDate(grievance.createdAt)} />
                    <DetailField label="Last Updated" value={formatDate(grievance.updatedAt)} />
                    {grievance.resolvedAt && <DetailField label="Resolved At" value={formatDate(grievance.resolvedAt)} />}
                    <DetailField label="Times Reopened by Citizen" value={String(grievance.reopenCount || 0)} />
                    {grievance.lastReopenedAt && (
                      <DetailField label="Last Reopened" value={formatDate(grievance.lastReopenedAt)} />
                    )}
                  </dl>

                  {["resolved", "closed"].includes(grievance.status) && (
                    <>
                      <h4 className="manager-detail__subheading">Citizen Feedback</h4>
                      {grievance.feedback?.rating ? (
                        <dl className="citizen-detail-list">
                          <DetailField label="Rating" value={`${grievance.feedback.rating} out of 5`} />
                          <DetailField label="Comment" value={grievance.feedback.comment} />
                          <DetailField label="Submitted" value={formatDate(grievance.feedback.submittedAt)} />
                        </dl>
                      ) : (
                        <p className="manager-detail__muted">The citizen has not rated this resolution yet.</p>
                      )}
                    </>
                  )}

                  <h4 className="manager-detail__subheading">Incident Location</h4>
                  <dl className="citizen-detail-list">
                    <DetailField
                      label="Address"
                      value={[
                        grievance.location?.address,
                        grievance.location?.city,
                        grievance.location?.state,
                        grievance.location?.postalCode,
                      ]
                        .filter(hasText)
                        .join(", ")}
                    />
                    <DetailField label="District" value={grievance.incidentLocation?.district} />
                    <DetailField label="City / Taluka" value={grievance.incidentLocation?.cityOrTaluka} />
                    <DetailField label="Village / Ward" value={grievance.incidentLocation?.villageOrWard} />
                    <DetailField label="Locality" value={grievance.incidentLocation?.locality} />
                    <DetailField label="Landmark" value={grievance.incidentLocation?.landmark} />
                    <DetailField label="Location Details" value={grievance.incidentLocation?.additionalDetails} />
                  </dl>

                  <h4 className="manager-detail__subheading">Submission & Resolution Context</h4>
                  <dl className="citizen-detail-list">
                    <DetailField label="Expected Resolution" value={grievance.submissionDetails?.expectedResolution} />
                    <DetailField label="Additional Remarks" value={grievance.submissionDetails?.additionalRemarks} />
                    <DetailField label="Evidence Description" value={grievance.submissionDetails?.evidenceDescription} />
                  </dl>
                </div>

                <div className="manager-subpanel">
                  <h3>Status History</h3>
                  {history.length ? (
                    <ul className="citizen-timeline">
                      {history.map((entry) => (
                        <li key={entry._id}>
                          <span className="citizen-timeline__dot" aria-hidden="true" />
                          <div>
                            <strong>
                              {entry.oldStatus && entry.oldStatus !== entry.newStatus
                                ? `${statusLabel(entry.oldStatus)} → ${statusLabel(entry.newStatus)}`
                                : statusLabel(entry.newStatus)}
                            </strong>
                            {entry.details && <p>{entry.details}</p>}
                            {entry.remarks && <p>Remarks: {entry.remarks}</p>}
                            <small>
                              {entry.changedBy?.name || "System"}
                              {entry.changedBy?.role ? ` (${entry.changedBy.role})` : ""} · {formatDate(entry.createdAt)}
                            </small>
                          </div>
                        </li>
                      ))}
                    </ul>
                  ) : (
                    <p className="manager-detail__muted">No status history recorded yet.</p>
                  )}
                </div>

                <GrievanceEscalationHistory
                  grievanceId={grievance._id}
                  canEscalate={["assigned", "in_progress"].includes(grievance.status)}
                />
              </div>

              {/* Right Column: Assigned Department, Manager Remarks & Actions, Priority */}
              <div className="manager-detail__col">
                <div className="manager-subpanel">
                  <h3>Assigned Department</h3>
                  <div className="manager-assigned-dept">
                    <Building2 size={18} aria-hidden="true" />
                    <div>
                      <strong>{grievance.departmentId?.name || "Unassigned"}</strong>
                      <small>Department assignment is managed by Administrators.</small>
                    </div>
                  </div>
                </div>

                <div className="manager-subpanel">
                  <h3>Manager Remarks & Actions</h3>
                  <label className="manager-detail__remarks">
                    <span>Manager Remarks</span>
                    <textarea
                      rows={4}
                      value={remarks}
                      onChange={(event) => setRemarks(event.target.value)}
                      placeholder="Enter remarks (required when resolving or reopening)…"
                      disabled={Boolean(busy)}
                    />
                  </label>

                  {allowedTransitions.length > 0 ? (
                    <div className="manager-detail__action-buttons">
                      {allowedTransitions.map((nextStatus) => {
                        const action = statusActionLabel(grievance.status, nextStatus);
                        return (
                          <Button
                            key={nextStatus}
                            type="button"
                            variant={action.variant}
                            loading={busy === `status:${nextStatus}`}
                            disabled={Boolean(busy)}
                            onClick={() => handleStatusClick(nextStatus)}
                          >
                            {action.label}
                          </Button>
                        );
                      })}
                    </div>
                  ) : (
                    <p className="manager-detail__muted">
                      No status transitions available for your role in the current status.
                    </p>
                  )}

                  {PRIORITY_EDITABLE_STATUSES.includes(grievance.status) && (
                    <form className="manager-detail__priority-form" onSubmit={handlePrioritySubmit}>
                      <label>
                        <span>Update Priority</span>
                        <select
                          value={priority}
                          onChange={(event) => setPriority(event.target.value)}
                          disabled={Boolean(busy)}
                        >
                          {PRIORITIES.map((item) => (
                            <option key={item} value={item}>
                              {priorityLabel(item)}
                            </option>
                          ))}
                        </select>
                      </label>
                      <label>
                        <span>Priority change note (optional)</span>
                        <input
                          type="text"
                          maxLength={500}
                          value={priorityRemarks}
                          onChange={(event) => setPriorityRemarks(event.target.value)}
                          placeholder="Why is the priority changing?"
                          disabled={Boolean(busy)}
                        />
                      </label>
                      <Button
                        type="submit"
                        variant="secondary"
                        loading={busy === "priority"}
                        disabled={Boolean(busy) || priority === grievance.priority}
                      >
                        Update Priority
                      </Button>
                    </form>
                  )}

                  <div className="manager-detail__pending-actions">
                    <p className="manager-detail__muted">
                      To record an escalation, use{" "}
                      <Link to={`/manager/escalations?grievanceId=${encodeURIComponent(grievance._id)}`}>Escalation Management</Link>.
                      Forwarding to Admin is not available until the project manager approves it.
                    </p>
                  </div>
                </div>
              </div>
            </div>
          ) : null}

          {pendingConfirm && (
            <ConfirmDialog
              open
              title={pendingConfirm.title}
              message={pendingConfirm.message}
              confirmLabel={pendingConfirm.confirmLabel}
              busy={Boolean(busy)}
              onCancel={() => setPendingConfirm(null)}
              onConfirm={() => applyStatusChange(pendingConfirm.nextStatus)}
            />
          )}
        </section>
      </div>
    </PortalLayout>
  );
}
