import { useState } from "react";
import { Link } from "react-router-dom";
import { CheckCircle2 } from "lucide-react";
import Alert from "../ui/Alert";
import Button from "../ui/Button";
import { attachmentService } from "../../services/attachmentService";

const statusLabel = (status) => String(status || "").replaceAll("_", " ");
const formatDateTime = (value) => (value ? new Date(value).toLocaleString() : "—");

// Shown after the backend has saved the grievance. Everything here comes from the backend's response
// (reference number, status, date) or from the citizen's own answers; nothing is made up in the browser.
// failedFiles: files whose upload failed after the grievance was saved; the citizen can try them again here.
export default function SubmissionSuccess({ grievance, citizenName, categoryName, departmentName, failedFiles = [] }) {
  const [pending, setPending] = useState(failedFiles);
  const [retrying, setRetrying] = useState(false);
  const [retryMessage, setRetryMessage] = useState("");

  async function retryUploads() {
    setRetrying(true);
    setRetryMessage("");
    const stillFailing = [];
    for (const file of pending) {
      try {
        await attachmentService.upload(grievance._id, file);
      } catch {
        stillFailing.push(file);
      }
    }
    setPending(stillFailing);
    if (stillFailing.length) setRetryMessage("Some files could not be uploaded. You can try again or add them later from the grievance page.");
    setRetrying(false);
  }

  return (
    <div className="gw-card gw-success">
      <div className="gw-success__body">
        <CheckCircle2 size={56} aria-hidden="true" className="gw-success__icon" />
        <h2>Grievance Submitted Successfully!</h2>
        <p>Your grievance has been successfully registered. Please keep your reference number for future tracking.</p>

        <div className="gw-success__reference" role="status">
          <span>Reference Number</span>
          <strong>{grievance.referenceNumber}</strong>
        </div>

        <dl className="gw-review__list gw-success__details">
          <div className="gw-review__row"><dt>Submitted On</dt><dd>{formatDateTime(grievance.createdAt)}</dd></div>
          <div className="gw-review__row"><dt>Initial Status</dt><dd className="gw-success__status">{statusLabel(grievance.status)}</dd></div>
          <div className="gw-review__row"><dt>Grievance Category</dt><dd>{categoryName || grievance.category}</dd></div>
          <div className="gw-review__row"><dt>Citizen Name</dt><dd>{citizenName || "—"}</dd></div>
          <div className="gw-review__row gw-review__row--wide">
            <dt>Concerned Department</dt>
            <dd>
              {departmentName || "To be decided by the portal staff"}
              <span className="gw-note"> {departmentName ? "Your suggested department. Staff will confirm the department that handles your grievance." : ""}</span>
            </dd>
          </div>
        </dl>

        {pending.length > 0 && (
          <div className="gw-success__warning">
            <Alert title="Some files were not uploaded">
              Your grievance is saved, but these files could not be attached: {pending.map((file) => file.name).join(", ")}.
            </Alert>
            {retryMessage && <p className="gw-error" role="alert">{retryMessage}</p>}
            <Button type="button" variant="secondary" loading={retrying} loadingText="Uploading…" onClick={retryUploads}>Try uploading again</Button>
          </div>
        )}

        <div className="gw-actions gw-success__actions">
          <Link className="btn btn--primary" to={`/citizen/grievances/${grievance._id}`}>View Grievance Details</Link>
          <Link className="btn btn--secondary" to="/citizen/track">Track Grievance</Link>
          <Link className="btn btn--secondary" to="/citizen/dashboard">Return to Dashboard</Link>
        </div>
      </div>
    </div>
  );
}
