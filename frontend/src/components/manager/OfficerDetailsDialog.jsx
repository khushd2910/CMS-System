import { useCallback, useEffect, useRef, useState } from "react";
import { X } from "lucide-react";
import Button from "../ui/Button";
import Alert from "../ui/Alert";
import { managerService } from "../../services/managerService";
import { availabilityLabel, endReasonLabel, historyLine } from "../../utils/officerWork";

const HISTORY_PAGE_SIZE = 10;

const formatDateTime = (value) =>
  value
    ? new Date(value).toLocaleString(undefined, { day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" })
    : "—";

// "View Details" box: one officer of the manager's department, their live counts and assignment history.
export default function OfficerDetailsDialog({ officerRecordId, onClose }) {
  const ref = useRef(null);
  const [officer, setOfficer] = useState(null);
  const [history, setHistory] = useState([]);
  const [pagination, setPagination] = useState(null);
  const [loading, setLoading] = useState(true);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [error, setError] = useState("");
  const [historyError, setHistoryError] = useState("");

  useEffect(() => {
    const dialog = ref.current;
    if (dialog && !dialog.open) dialog.showModal();
  }, []);

  const loadHistory = useCallback(
    async (page) => {
      setHistoryLoading(true);
      setHistoryError("");
      try {
        const result = await managerService.assignmentHistory({ officerId: officerRecordId, page, limit: HISTORY_PAGE_SIZE });
        setHistory((current) => (page === 1 ? result.history || [] : [...current, ...(result.history || [])]));
        setPagination(result.pagination || null);
      } catch (loadError) {
        setHistoryError(loadError.message || "Could not load assignment history.");
      } finally {
        setHistoryLoading(false);
      }
    },
    [officerRecordId]
  );

  const loadOfficer = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const result = await managerService.officer(officerRecordId);
      setOfficer(result.officer);
      loadHistory(1);
    } catch (loadError) {
      setError(loadError.message || "Could not load officer details.");
    } finally {
      setLoading(false);
    }
  }, [officerRecordId, loadHistory]);

  useEffect(() => {
    loadOfficer();
  }, [loadOfficer]);

  const hasMore = pagination && pagination.page < pagination.totalPages;

  return (
    <dialog
      ref={ref}
      className="mo-dialog"
      aria-labelledby="mo-details-title"
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
      onClose={onClose}
    >
      <div className="mo-dialog__head">
        <h2 id="mo-details-title">Officer Details</h2>
        <button type="button" className="mo-dialog__close" onClick={onClose} aria-label="Close officer details">
          <X size={18} aria-hidden="true" />
        </button>
      </div>

      {loading ? (
        <p className="manager-empty" role="status">Loading officer details…</p>
      ) : error ? (
        <Alert title="Could not load officer">
          <div className="manager-error-row">
            <span>{error}</span>
            <button type="button" className="manager-link-btn" onClick={loadOfficer}>Try again</button>
          </div>
        </Alert>
      ) : officer ? (
        <>
          <dl className="mo-details">
            <div><dt>Officer ID</dt><dd>{officer.officerId}</dd></div>
            <div><dt>Full Name</dt><dd>{officer.name}</dd></div>
            <div><dt>Email</dt><dd>{officer.email || "—"}</dd></div>
            <div><dt>Contact Number</dt><dd>{officer.contactNumber || "—"}</dd></div>
            <div><dt>Department</dt><dd>{officer.department?.name || "—"}</dd></div>
            <div><dt>Designation</dt><dd>{officer.designation}</dd></div>
            <div>
              <dt>Status</dt>
              <dd>
                <span className={`mo-pill mo-pill--${officer.availability}`}>{availabilityLabel(officer.availability)}</span>
                {" "}({officer.status === "active" ? "Active" : "Inactive"})
              </dd>
            </div>
            <div><dt>Active Grievances</dt><dd>{officer.activeCases}</dd></div>
            <div><dt>Completed Grievances</dt><dd>{officer.completedCases}</dd></div>
          </dl>

          <h3 className="mo-dialog__sub">Assignment History</h3>
          {historyError && (
            <Alert title="Could not load history">
              <div className="manager-error-row">
                <span>{historyError}</span>
                <button type="button" className="manager-link-btn" onClick={() => loadHistory(1)}>Try again</button>
              </div>
            </Alert>
          )}
          {historyLoading && !history.length ? (
            <p className="manager-empty" role="status">Loading assignment history…</p>
          ) : history.length ? (
            <>
              <ol className="mo-history">
                {history.map((entry) => (
                  <li key={entry.id}>
                    <strong>{entry.grievance.referenceNumber || "Grievance"}</strong>
                    {entry.grievance.title ? ` — ${entry.grievance.title}` : ""}
                    <span className="mo-history__line">{historyLine(entry)}</span>
                    <span className="mo-history__meta">
                      {formatDateTime(entry.assignedAt)}
                      {entry.assignedBy?.name ? ` by ${entry.assignedBy.name}` : ""}
                      {entry.isCurrent ? " · Current assignment" : entry.endedAt ? ` · Ended ${formatDateTime(entry.endedAt)}${endReasonLabel(entry.endReason) ? ` (${endReasonLabel(entry.endReason)})` : ""}` : ""}
                    </span>
                    {entry.remarks && <span className="mo-history__remarks">Remarks: {entry.remarks}</span>}
                  </li>
                ))}
              </ol>
              {hasMore && (
                <Button type="button" variant="secondary" loading={historyLoading} loadingText="Loading…" onClick={() => loadHistory(pagination.page + 1)}>
                  Load more
                </Button>
              )}
            </>
          ) : !historyError ? (
            <p className="manager-empty">No grievances have been assigned to this officer yet.</p>
          ) : null}
        </>
      ) : null}

      <div className="mo-dialog__actions">
        <Button type="button" variant="secondary" onClick={onClose}>Close</Button>
      </div>
    </dialog>
  );
}
