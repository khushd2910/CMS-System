import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { managerService } from "../../services/managerService";
import { priorityLabel, statusLabel } from "../../utils/grievanceRules";

// Escalation history of ONE grievance, shown on the Department Manager's Grievance Details page.
// Real records only (GET /api/manager/escalations/history?grievanceId=...); the server limits it to the manager's own department.
// `refreshKey` lets the page reload it after something changed. No level / recipient is shown: none is approved yet.
const formatDateTime = (value) =>
  value
    ? new Date(value).toLocaleString(undefined, { day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" })
    : "—";

export default function GrievanceEscalationHistory({ grievanceId, canEscalate, refreshKey = 0 }) {
  const [state, setState] = useState({ status: "loading", items: [], message: "" });

  useEffect(() => {
    let active = true;
    setState((current) => ({ ...current, status: "loading" }));
    managerService
      .escalationHistory({ grievanceId, limit: 20 })
      .then((result) => active && setState({ status: "ready", items: result.items || [], message: "" }))
      .catch((error) => active && setState({ status: "error", items: [], message: error.message || "Could not load escalation history." }));
    return () => { active = false; };
  }, [grievanceId, refreshKey]);

  return (
    <div className="manager-subpanel" aria-labelledby="grievance-esc-title">
      <h3 id="grievance-esc-title">Escalation History</h3>
      {state.status === "loading" && <p className="manager-detail__muted" role="status">Loading escalation history…</p>}
      {state.status === "error" && <p className="manager-detail__muted" role="alert">{state.message}</p>}
      {state.status === "ready" && state.items.length === 0 && (
        <p className="manager-detail__muted">This grievance has not been escalated.</p>
      )}
      {state.items.length > 0 && (
        <ol className="esc-timeline">
          {state.items.map((entry) => (
            <li key={entry.id} className="esc-timeline__item">
              <span className="esc-timeline__dot" aria-hidden="true" />
              <div>
                <p className="esc-timeline__time"><time dateTime={entry.escalatedAt}>{formatDateTime(entry.escalatedAt)}</time></p>
                <p className="esc-timeline__remarks">“{entry.remarks}”</p>
                <p className="esc-timeline__meta">
                  By {entry.escalatedBy?.name || "a manager"}
                  {entry.statusAtEscalation ? ` · status ${statusLabel(entry.statusAtEscalation)}` : ""}
                  {entry.priorityAtEscalation ? ` · priority ${priorityLabel(entry.priorityAtEscalation)}` : ""}
                  {entry.officerAtEscalation ? ` · officer ${entry.officerAtEscalation.name}` : ""}
                </p>
              </div>
            </li>
          ))}
        </ol>
      )}
      {canEscalate ? (
        <p className="manager-detail__muted">
          <Link to={`/manager/escalations?grievanceId=${encodeURIComponent(grievanceId)}`}>Escalate this grievance</Link>
        </p>
      ) : (
        <p className="manager-detail__muted">Only grievances that are Assigned or In Progress can be escalated.</p>
      )}
    </div>
  );
}
