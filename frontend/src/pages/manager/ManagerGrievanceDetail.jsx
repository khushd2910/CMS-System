import { useCallback, useEffect, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { ArrowLeft } from "lucide-react";
import PortalLayout from "../../components/layout/PortalLayout";
import AttachmentsPanel from "../../components/AttachmentsPanel";
import Alert from "../../components/ui/Alert";
import Button from "../../components/ui/Button";
import ConfirmDialog from "../../components/grievance/ConfirmDialog";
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

const BREADCRUMB = [
  { label: "Home", to: "/" },
  { label: "Manager Dashboard", to: "/manager/dashboard" },
  { label: "Department Grievances", to: "/manager/grievances" },
  { label: "Grievance Details" },
];

const formatDate = (value) => (value ? new Date(value).toLocaleString() : "—");
const hasText = (value) => value !== undefined && value !== null && String(value).trim() !== "";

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
  const [result, setResult] = useState(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState("");
  const [errorMessage, setErrorMessage] = useState("");
  const [notice, setNotice] = useState("");
  const [remarks, setRemarks] = useState("");
  const [priority, setPriority] = useState("");
  const [pendingConfirm, setPendingConfirm] = useState(null);

  const loadDetail = useCallback(async () => {
    setLoading(true);
    try {
      const data = await managerService.grievance(id);
      setResult(data);
      setPriority(data?.grievance?.priority || "medium");
      setErrorMessage("");
    } catch (error) {
      setErrorMessage(error.message || "Could not load grievance details.");
    } finally {
      setLoading(false);
    }
  }, [id]);

  useEffect(() => {
    loadDetail();
  }, [loadDetail]);

  async function applyStatusChange(nextStatus) {
    const grievance = result?.grievance;
    if (!grievance) return;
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
      setErrorMessage(error.message || "Could not update grievance status.");
    } finally {
      setBusy("");
      setPendingConfirm(null);
    }
  }

  function handleStatusClick(nextStatus) {
    const grievance = result?.grievance;
    if (!grievance) return;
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
    if (!grievance || priority === grievance.priority) return;
    setBusy("priority");
    setErrorMessage("");
    setNotice("");
    try {
      await managerService.updateGrievancePriority(id, {
        priority,
        ...(remarks.trim() ? { remarks: remarks.trim() } : {}),
      });
      setRemarks("");
      setNotice(`Priority updated to ${priorityLabel(priority)}.`);
      await loadDetail();
    } catch (error) {
      setErrorMessage(error.message || "Could not update priority.");
    } finally {
      setBusy("");
    }
  }

  const grievance = result?.grievance;
  const history = result?.history || [];
  const allowedTransitions = result?.allowedTransitions || [];

  return (
    <PortalLayout title="Grievance Details & Review" breadcrumb={BREADCRUMB}>
      <div className="manager-dashboard">
        <section className="manager-panel manager-detail" aria-labelledby="manager-detail-heading">
          <div className="manager-grievances__header">
            <div>
              <h1 className="manager-page-title" id="manager-detail-heading">
                {grievance ? `${grievance.referenceNumber} — ${grievance.title}` : "Grievance Details"}
              </h1>
              {grievance && (
                <div className="manager-detail__badges">
                  <span className={`citizen-status citizen-status--${statusSlug(grievance.status)}`}>
                    {statusLabel(grievance.status)}
                  </span>
                  <span className={`manager-badge manager-badge--priority-${grievance.priority || "medium"}`}>
                    Priority: {priorityLabel(grievance.priority)}
                  </span>
                </div>
              )}
            </div>
            <Button type="button" variant="secondary" onClick={() => navigate(-1)}>
              <ArrowLeft size={16} aria-hidden="true" /> Back
            </Button>
          </div>

          {errorMessage && <Alert title="Action failed">{errorMessage}</Alert>}
          {notice && <p className="citizen-notice" role="status">{notice}</p>}

          {loading && !grievance ? (
            <p className="manager-empty" role="status">Loading grievance details…</p>
          ) : grievance ? (
            <div className="manager-detail__grid">
              <div className="manager-detail__main">
                <div className="manager-subpanel">
                  <h3>Grievance Summary</h3>
                  <dl className="citizen-detail-list">
                    <div><dt>Reference</dt><dd>{grievance.referenceNumber}</dd></div>
                    <div><dt>Category</dt><dd>{grievance.category}</dd></div>
                    <div><dt>Department</dt><dd>{grievance.departmentId?.name || "—"}</dd></div>
                    <div><dt>Submitted</dt><dd>{formatDate(grievance.createdAt)}</dd></div>
                    {grievance.resolvedAt && <div><dt>Resolved At</dt><dd>{formatDate(grievance.resolvedAt)}</dd></div>}
                    <div><dt>Citizen</dt><dd>{grievance.citizenId?.name || grievance.citizenSnapshot?.name || "—"}</dd></div>
                    <div>
                      <dt>Location</dt>
                      <dd>
                        {[
                          grievance.location?.address,
                          grievance.location?.city,
                          grievance.location?.state,
                          grievance.location?.postalCode,
                        ]
                          .filter(hasText)
                          .join(", ") || "Not provided"}
                      </dd>
                    </div>
                  </dl>
                  <h4 className="manager-detail__subheading">Description</h4>
                  <p className="citizen-detail__description">{grievance.description}</p>
                </div>

                <div className="manager-subpanel">
                  <AttachmentsPanel
                    grievanceId={grievance._id}
                    canUpload={canAttachFiles(grievance.status)}
                    canDelete={canAttachFiles(grievance.status)}
                  />
                </div>
              </div>

              <div className="manager-detail__side">
                <div className="manager-subpanel">
                  <h3>Department Actions</h3>
                  <label className="manager-detail__remarks">
                    <span>Remarks (required when resolving or reopening)</span>
                    <textarea
                      rows={3}
                      value={remarks}
                      onChange={(event) => setRemarks(event.target.value)}
                      placeholder="Enter progress notes or resolution remarks…"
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
                      <Button
                        type="submit"
                        variant="secondary"
                        loading={busy === "priority"}
                        disabled={Boolean(busy) || priority === grievance.priority}
                      >
                        Save Priority
                      </Button>
                    </form>
                  )}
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
                              {entry.action === "department_assigned"
                                ? "Department Assigned"
                                : entry.action === "priority_changed"
                                  ? "Priority Changed"
                                  : statusLabel(entry.newStatus)}
                            </strong>
                            {entry.details && <p>{entry.details}</p>}
                            {entry.remarks && <p>{entry.remarks}</p>}
                            <small>
                              {entry.changedBy?.name || "System"} · {formatDate(entry.createdAt)}
                            </small>
                          </div>
                        </li>
                      ))}
                    </ul>
                  ) : (
                    <p className="manager-detail__muted">No status history recorded yet.</p>
                  )}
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
