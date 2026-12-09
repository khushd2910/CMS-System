import { useCallback, useEffect, useRef, useState } from "react";
import { Link, useLocation, useParams } from "react-router-dom";
import Alert from "../../components/ui/Alert";
import Button from "../../components/ui/Button";
import AttachmentsPanel from "../../components/AttachmentsPanel";
import CitizenGrievanceActions from "../../components/CitizenGrievanceActions";
import PortalLayout from "../../components/layout/PortalLayout";
import { useAuth } from "../../context/AuthContext";
import { citizenService } from "../../services/citizenService";
import { formatLocationSummary } from "../../utils/locationDetails";
import { canAttachFiles, displayStatus, priorityLabel } from "../../utils/grievanceRules";
import { formatDateTime as formatDate } from "../../utils/dateTime";
import { formatIncidentDate } from "../../utils/descriptionMedia";

const statusLabel = (status) => String(status || "").replaceAll("_", " ");
const shown = (value) => {
  const text = String(value ?? "").trim();
  return text || "Not provided";
};
const ACTION_TITLES = {
  department_assigned: "Department assignment updated",
  withdrawn: "Withdrawn by you",
  edited: "You edited the grievance",
  reopened: "You reopened the grievance",
  information_requested: "You sent a message to the staff",
  review_requested: "You asked for a review",
  feedback_given: "You rated the handling",
};

export default function CitizenGrievanceDetail() {
  const { id } = useParams();
  const location = useLocation();
  const { user } = useAuth();
  const [result, setResult] = useState(null);
  const [loading, setLoading] = useState(true);
  const [errorMessage, setErrorMessage] = useState("");
  const [attachedCount, setAttachedCount] = useState(null); // filled once the attachment list has loaded

  // The newest request wins: a slow answer from an earlier request (or from another grievance, or after leaving the
  // page) is ignored, so it can never overwrite newer data.
  const latestRequest = useRef(0);
  const [refreshError, setRefreshError] = useState("");

  // Refreshes the page after an action. It never throws: if the refresh fails the old data stays on screen, but with
  // a clear "may be out of date" warning and a Try again button, instead of looking like the latest state.
  const reload = useCallback(async () => {
    const ticket = ++latestRequest.current;
    try {
      const data = await citizenService.grievance(id);
      if (ticket !== latestRequest.current) return;
      setResult(data);
      setErrorMessage("");
      setRefreshError("");
    } catch (error) {
      if (ticket !== latestRequest.current) return;
      setRefreshError(error?.message || "Could not refresh this grievance.");
    }
  }, [id]);

  useEffect(() => {
    const ticket = ++latestRequest.current;
    setLoading(true);
    setResult(null);
    setRefreshError("");
    citizenService.grievance(id)
      .then((data) => {
        if (ticket !== latestRequest.current) return;
        setResult(data);
        setErrorMessage("");
      })
      .catch((error) => {
        if (ticket === latestRequest.current) setErrorMessage(error?.message || "Could not load this grievance.");
      })
      .finally(() => {
        if (ticket === latestRequest.current) setLoading(false);
      });
    return () => { latestRequest.current += 1; };
  }, [id]);

  const grievance = result?.grievance;
  // Files are uploaded after the grievance is saved. If fewer arrived than the citizen chose, say so for as long as
  // files can still be added (this survives reloads, unlike the message on the submission screen).
  const expectedFiles = grievance?.expectedAttachmentCount || 0;
  const missingFiles = attachedCount !== null && canAttachFiles(grievance?.status) ? expectedFiles - attachedCount : 0;
  const categoryDetails = grievance?.categoryDetails || {};
  const submission = grievance?.submissionDetails || {};
  const incidentLocation = grievance?.incidentLocation || {};
  const locationSummary = formatLocationSummary({
    address: grievance?.location?.address,
    locality: incidentLocation.locality,
    villageOrWard: incidentLocation.villageOrWard,
    cityOrTaluka: incidentLocation.cityOrTaluka || grievance?.location?.city,
    district: incidentLocation.district,
    landmark: incidentLocation.landmark,
    pinCode: grievance?.location?.postalCode,
  }, grievance?.location?.state);

  return (
    <PortalLayout title="Grievance Details">
      <section className="citizen-page citizen-detail" aria-labelledby="citizen-detail-title">
        <p className="citizen-eyebrow">Track your submission</p>
        <div className="citizen-detail__heading">
          <div>
            <h1 id="citizen-detail-title">{grievance?.title || "Grievance Details"}</h1>
            {grievance && <p>{grievance.referenceNumber} · Filed {formatDate(grievance.createdAt)}</p>}
          </div>
          {grievance && (
            <span className={`citizen-status citizen-status--${displayStatus(grievance).replaceAll("_", "-")}`}>
              {statusLabel(displayStatus(grievance))}
            </span>
          )}
        </div>
        {location.state?.created && grievance && (
          <p className="citizen-notice" role="status">
            Your grievance has been submitted. Save this reference number: <strong>{grievance.referenceNumber}</strong>
          </p>
        )}
        {location.state?.uploadFailures?.length > 0 && grievance && (
          <Alert title="Some files were not uploaded">
            Your grievance was submitted, but these files could not be uploaded: {location.state.uploadFailures.join(", ")}.
            You can add them again in the Attachments section below.
          </Alert>
        )}
        {errorMessage && <Alert title="Grievance unavailable">{errorMessage}</Alert>}
        {refreshError && grievance && (
          <Alert title="This page may be out of date">
            {refreshError} What you see below is the last version that loaded.{" "}
            <Button type="button" variant="secondary" onClick={reload}>Try again</Button>
          </Alert>
        )}
        {missingFiles > 0 && (
          <Alert title="Some of your files are missing">
            You chose {expectedFiles} file{expectedFiles === 1 ? "" : "s"} when you submitted, but only {attachedCount} {attachedCount === 1 ? "is" : "are"} attached.
            Add the missing {missingFiles === 1 ? "file" : "files"} in the Attachments section below.
          </Alert>
        )}
        {loading ? (
          <p className="citizen-empty" role="status">Loading grievance details…</p>
        ) : grievance ? (
          <>
            <div className="citizen-detail__grid">
              <section className="citizen-panel">
                <h2>Grievance information</h2>
                <dl className="citizen-detail-list">
                  <div><dt>Category</dt><dd>{grievance.category}</dd></div>
                  <div><dt>Subcategory</dt><dd>{shown(categoryDetails.subcategory)}</dd></div>
                  {categoryDetails.otherDetails && (
                    <div><dt>Other details</dt><dd>{categoryDetails.otherDetails}</dd></div>
                  )}
                  <div><dt>Nature of grievance</dt><dd>{shown(categoryDetails.natureOfGrievance)}</dd></div>
                  <div><dt>Incident date</dt><dd>{shown(formatIncidentDate(categoryDetails.incidentDate))}</dd></div>
                  <div><dt>Requested department</dt><dd>{shown(grievance.requestedDepartmentId?.name)}</dd></div>
                  <div><dt>Assigned department</dt><dd>{grievance.departmentId?.name || "Awaiting assignment"}</dd></div>
                  <div><dt>Priority</dt><dd>{priorityLabel(grievance.priority) || "Medium"}</dd></div>
                  <div><dt>Incident location</dt><dd>{locationSummary || "Not provided"}</dd></div>
                  <div><dt>Last updated</dt><dd>{formatDate(grievance.updatedAt)}</dd></div>
                </dl>
                <h3>Description</h3>
                <p className="citizen-detail__description">{grievance.description}</p>
                <h3>Expected resolution</h3>
                <p className="citizen-detail__description">{shown(submission.expectedResolution)}</p>
                <h3>Additional remarks</h3>
                <p className="citizen-detail__description">{shown(submission.additionalRemarks)}</p>
                <h3>Evidence description</h3>
                <p className="citizen-detail__description">{shown(submission.evidenceDescription)}</p>
              </section>
              <section className="citizen-panel" aria-labelledby="citizen-timeline-title">
                <h2 id="citizen-timeline-title">Status History</h2>
                {result.history?.length ? (
                  <ol className="citizen-timeline">
                    {result.history.map((item) => {
                      const timelineStatus = item.action === "withdrawn" ? "withdrawn" : item.newStatus;
                      return (
                        <li key={item._id}>
                          <span className="citizen-timeline__dot" aria-hidden="true" />
                          <div>
                            <strong>{ACTION_TITLES[item.action] || statusLabel(item.newStatus)}</strong>
                            <p>{item.oldStatus && item.oldStatus !== timelineStatus
                              ? `Status: ${statusLabel(item.oldStatus)} → ${statusLabel(timelineStatus)}`
                              : `Status: ${statusLabel(timelineStatus)}`}</p>
                            {item.remarks && (
                              <p className="citizen-timeline__remarks"><strong>{item.changedBy?.name === "You" ? "Your note" : "Remarks from staff"}:</strong> {item.remarks}</p>
                            )}
                            <small>{item.changedBy?.name || "Portal staff"} · {formatDate(item.createdAt)}</small>
                          </div>
                        </li>
                      );
                    })}
                  </ol>
                ) : <p className="citizen-empty">No status updates have been recorded yet.</p>}
              </section>
            </div>
            <CitizenGrievanceActions grievance={grievance} onChanged={reload} />
            <AttachmentsPanel
              grievanceId={grievance._id}
              canUpload={canAttachFiles(grievance.status)}
              currentUserId={user?.id}
              userRole={user?.role}
              grievanceStatus={grievance.status}
              onLoaded={setAttachedCount}
            />
            <div className="citizen-page__actions">
              <Link to="/citizen/grievances">Back to grievance history</Link>
              <Link to="/citizen/dashboard">Dashboard</Link>
            </div>
          </>
        ) : null}
      </section>
    </PortalLayout>
  );
}
