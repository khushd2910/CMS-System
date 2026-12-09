import { useEffect, useMemo, useRef, useState } from "react";
import { Link, Navigate, useNavigate } from "react-router-dom";
import { ShieldCheck } from "lucide-react";
import Alert from "../../components/ui/Alert";
import Button from "../../components/ui/Button";
import WizardFrame, { DASHBOARD_PATH } from "../../components/grievance/WizardFrame";
import ConfirmDialog from "../../components/grievance/ConfirmDialog";
import ReviewSection from "../../components/grievance/ReviewSection";
import PendingFileItem from "../../components/grievance/PendingFileItem";
import SubmissionSuccess from "../../components/grievance/SubmissionSuccess";
import { useAuth } from "../../context/AuthContext";
import { newSubmissionKey, useGrievanceDraft } from "../../hooks/useGrievanceDraft";
import { useUnloadWarning } from "../../hooks/useUnloadWarning";
import { attachmentService } from "../../services/attachmentService";
import { citizenService } from "../../services/citizenService";
import { isDocumentFile, isImageFile, isVideoFile, formatIncidentDate } from "../../utils/descriptionMedia";
import { getDraftFiles, getPendingFiles, saveFailedUploads, setPendingFiles } from "../../utils/pendingAttachments";
import { describeUploadError } from "../../utils/uploadErrors";
import { buildSubmission, composeDescription } from "../../utils/submitGrievance";
import { STEP1_PATH } from "./NewGrievancePersonalDetails";
import { STEP2_PATH } from "./NewGrievanceCategoryDepartment";
import { STEP3_PATH } from "./NewGrievanceLocationDetails";
import { STEP4_PATH } from "./NewGrievanceDescriptionMedia";

export const STEP5_PATH = "/citizen/grievances/new/review";
const STEP_PATHS = { 1: STEP1_PATH, 2: STEP2_PATH, 3: STEP3_PATH, 4: STEP4_PATH };
const INTRO = "Please review all the information carefully before submitting your grievance.";

function describeError(error) {
  if (error.code === "TIMEOUT") {
    // Every submission carries an idempotency key, so the server returns the same grievance on a retry instead of making a second one.
    return "The server took too long to respond. It is safe to try again: if your grievance was already saved, it will not be submitted twice.";
  }
  if (error.status === 0) return "Could not reach the server. Check your internet connection and try again. Your information has been kept.";
  if (error.status === 400) return error.message;
  if (error.status === 403) return "Your account is not allowed to submit grievances.";
  if (error.status === 429) return "Too many requests. Please wait a little and try again.";
  // The same submission key was already used for different details; submit() has just issued a fresh key.
  if (error.status === 409 && error.serverCode === "SUBMISSION_CHANGED") return error.message;
  return "Something went wrong while submitting. Your information has been kept; please try again in a few minutes.";
}

// Step 5 of 5: Review & Submit.
// Shows the saved answers of Steps 1-4, each with an Edit button that goes back to its own step (what was typed is
// kept there). When the citizen confirms, the grievance is created with the existing POST /api/grievances, then each
// chosen file is uploaded with POST /api/grievances/:id/attachments. The reference number, status and dates on the
// success screen are the backend's own. The saved form data is cleared only after the grievance has been saved.
export default function NewGrievanceReviewSubmit() {
  const navigate = useNavigate();
  const { user } = useAuth();
  const { draft, saveStep, clearDraft } = useGrievanceDraft(user?.id);

  const [declared, setDeclared] = useState({ truth: false, review: false });
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [stage, setStage] = useState("");
  const [submitError, setSubmitError] = useState("");
  const [canceledNotice, setCanceledNotice] = useState(""); // set when the citizen cancels file uploads AFTER the grievance was saved
  const [result, setResult] = useState(null); // { grievance, failedFiles, summary } once the backend has saved it
  const [uploadStates, setUploadStates] = useState([]);
  const [confirmingCancel, setConfirmingCancel] = useState(false);
  const submittingRef = useRef(false); // a second click can arrive before React re-renders, so a flag guards too
  const uploadAbortRef = useRef(null);
  const uploadedFilesRef = useRef(new Set());
  const leavingRef = useRef(false);

  const [files, setFiles] = useState(() => getPendingFiles(user?.id));
  useEffect(() => {
    if (!user?.id || files.length) return;
    getDraftFiles(user.id).then((savedFiles) => { if (savedFiles.length) setFiles(savedFiles); });
  }, [user?.id, files.length]);
  const { payload, problems } = useMemo(() => buildSubmission(draft, files), [draft, files]);
  // Files exist only in page memory: warn before a reload or tab close would lose them (not needed once saved).
  useUnloadWarning(files.length > 0 && !result);

  // After a successful save the draft is cleared, so show the success screen before any "earlier steps first" check.
  if (result) {
    return (
      <WizardFrame currentStep={6} intro="Your grievance has been registered.">
        <SubmissionSuccess userId={user?.id} grievance={result.grievance} citizenName={result.summary.citizenName}
          categoryName={result.summary.category} departmentName={result.summary.department} failedUploads={result.failedFiles} />
      </WizardFrame>
    );
  }

  // Steps 1-4 must be done first (for example if someone opens this address directly).
  if (!leavingRef.current) {
    if (!draft.personalDetails) return <Navigate to={STEP1_PATH} replace />;
    if (!draft.categoryDepartment) return <Navigate to={STEP2_PATH} replace />;
    if (!draft.locationDetails) return <Navigate to={STEP3_PATH} replace />;
    if (!draft.descriptionMedia) return <Navigate to={STEP4_PATH} replace />;
  }

  const personal = draft.personalDetails || {};
  const category = draft.categoryDepartment || {};
  const location = draft.locationDetails || {};
  const media = draft.descriptionMedia || {};
  const images = files.filter(isImageFile);
  const videos = files.filter(isVideoFile);
  const documents = files.filter(isDocumentFile);
  const filesLost = (media.attachmentCount || 0) > 0 && files.length === 0;
  const canSubmit = problems.length === 0 && declared.truth && declared.review && !busy;
  const submitBlockReason = problems.length
    ? "Fix the items listed above before submitting."
    : !declared.truth && !declared.review
      ? "Accept both declarations before submitting."
      : !declared.truth
        ? "Accept the truth declaration before submitting."
        : !declared.review
          ? "Confirm that you reviewed the information before submitting."
          : busy ? "Submission is in progress." : "";

  async function submit() {
    if (submittingRef.current || result) return;
    submittingRef.current = true;
    setBusy(true);
    setSubmitError("");
    setCanceledNotice("");
    setStage("Submitting your grievance…");
    let savedReference = ""; // filled once the backend has the grievance
    try {
      // The submission key makes a RETRY safe: the server returns the grievance it already saved. That must only
      // happen for the SAME details. If anything was edited since the last attempt (and that attempt may have been
      // saved but not answered, for example after a timeout), a fresh key is used so the new details are not lost.
      // The number of files is left out of the comparison: dropping a failed file must not start a second grievance.
      const fingerprint = JSON.stringify({ ...payload, idempotencyKey: undefined, attachmentCount: undefined });
      let idempotencyKey = payload.idempotencyKey;
      if (draft.lastAttempt && draft.lastAttempt !== fingerprint) {
        idempotencyKey = newSubmissionKey();
        saveStep("submissionKey", idempotencyKey);
      }
      saveStep("lastAttempt", fingerprint);
      const { grievance } = await citizenService.createGrievance({
        ...payload,
        idempotencyKey,
        declarations: { truth: true, review: true },
      }).catch((error) => {
        // Safety net: the server saw this key with different details. Use a new key for the next press of Submit.
        if (error.status === 409 && error.serverCode === "SUBMISSION_CHANGED") saveStep("submissionKey", newSubmissionKey());
        throw error;
      });
      // The grievance is saved. Files are uploaded one by one; if one fails we do NOT undo the grievance,
      // we keep the file so the success screen can offer to try it again.
      savedReference = grievance.referenceNumber || "";
      const failedFiles = [];
      const uploadController = new AbortController();
      uploadAbortRef.current = uploadController;
      setUploadStates(files.map((file) => ({ file, status: "pending", progress: 0 })));
      for (const [index, file] of files.entries()) {
        setStage(`Uploading file ${index + 1} of ${files.length}…`);
        try {
          await attachmentService.upload(grievance._id, file, {
            signal: uploadController.signal,
            onProgress: (progress) => {
              setStage(`Uploading file ${index + 1} of ${files.length} (${Math.round(progress * 100)}%)...`);
              setUploadStates((current) => current.map((item) => item.file === file ? { ...item, status: "uploading", progress } : item));
            },
          });
          uploadedFilesRef.current.add(`${file.name}:${file.size}:${file.lastModified}`);
          setUploadStates((current) => current.map((item) => item.file === file ? { ...item, status: "complete", progress: 1 } : item));
        } catch (uploadError) {
          if (uploadError.code === "ABORTED") throw uploadError;
          failedFiles.push({ file, ...describeUploadError(uploadError) }); // keep the real reason, not just the name
          setUploadStates((current) => current.map((item) => item.file === file ? { ...item, status: "failed" } : item));
        }
      }
      setResult({
        grievance,
        failedFiles,
        summary: { citizenName: personal.fullName, category: category.category, department: category.departmentName },
      });
      await saveFailedUploads(user?.id, grievance._id, failedFiles);
      setConfirming(false);
      clearDraft(); // only now: the backend has the grievance
    } catch (error) {
      if (error.code === "ABORTED") {
        // The grievance already exists at this point, so this is NOT a failed submission.
        setCanceledNotice(`Your grievance${savedReference ? ` (${savedReference})` : ""} has been saved. File upload was canceled. Files already uploaded are kept. Press "Submit Grievance" again to upload the remaining files; this will not create a second grievance.`);
      } else setSubmitError(describeError(error));
      submittingRef.current = false; // allow another try; the form data is untouched
    } finally {
      uploadAbortRef.current = null;
      setBusy(false);
      setStage("");
    }
  }

  function cancelUpload() {
    uploadAbortRef.current?.abort();
    const remaining = files.filter((file) => !uploadedFilesRef.current.has(`${file.name}:${file.size}:${file.lastModified}`));
    setFiles(remaining);
    setPendingFiles(user?.id, remaining);
    setConfirming(false);
    setBusy(false);
    submittingRef.current = false;
  }

  function confirmCancel() {
    leavingRef.current = true;
    clearDraft();
    navigate(DASHBOARD_PATH);
  }

  const go = (step) => () => navigate(STEP_PATHS[step]);
  const toggle = (name) => (event) => setDeclared((current) => ({ ...current, [name]: event.target.checked }));
  const fileList = (items) => items.length > 0 && (
    <ul className="gw-files">
      {items.map((file) => <PendingFileItem key={`${file.name}-${file.size}-${file.lastModified}`} file={file} />)}
    </ul>
  );

  return (
    <WizardFrame currentStep={5} intro={INTRO}>
      <div className="gw-card">
        <form className="gw-form" onSubmit={(event) => { event.preventDefault(); if (canSubmit) { setSubmitError(""); setConfirming(true); } }} noValidate aria-labelledby="gw-form-title">
          <h2 id="gw-form-title">Review Your Grievance</h2>

          {problems.length > 0 && (
            <Alert title="Please correct the following before submitting">
              <ul className="gw-problems">
                {problems.map((problem, index) => (
                  <li key={`${problem.step}-${index}`}>
                    {problem.message} <Link to={STEP_PATHS[problem.step]}>Edit step {problem.step}</Link>
                  </li>
                ))}
              </ul>
            </Alert>
          )}
          {submitError && !confirming && <Alert title="Grievance not submitted">{submitError}</Alert>}
          {canceledNotice && !confirming && <Alert title="Grievance saved. File upload canceled">{canceledNotice}</Alert>}

          <ReviewSection title="Personal Details" editLabel="Edit personal details" onEdit={go(1)} rows={[
            { label: "Full Name", value: personal.fullName },
            { label: "Email Address", value: personal.email },
            { label: "Residential Address", value: personal.address, wide: true },
          ]} />

          <ReviewSection title="Category & Title" editLabel="Edit category and title" onEdit={go(2)} rows={[
            { label: "Grievance Title", value: category.title, wide: true },
            { label: "Grievance Category", value: category.category },
            { label: "Grievance Subcategory", value: category.subcategory },
            { label: "Concerned Department", value: category.departmentName },
            { label: "Nature of Grievance", value: category.natureOfGrievance },
            { label: "Date of Incident", value: formatIncidentDate(category.incidentDate) },
            ...(category.otherDetails ? [{ label: "Other Category Details", value: category.otherDetails, wide: true }] : []),
          ]} />

          <ReviewSection title="Location Details" editLabel="Edit location details" onEdit={go(3)} rows={[
            { label: "District", value: location.district },
            { label: "Taluka / City", value: location.cityOrTaluka },
            { label: "Village / Ward", value: location.villageOrWard },
            { label: "Area / Locality", value: location.locality },
            { label: "Complete Incident Address", value: location.address, wide: true },
            { label: "PIN Code", value: location.pinCode },
            { label: "Landmark", value: location.landmark },
            { label: "Location Type", value: location.locationType },
            { label: "Additional Location Details", value: location.additionalDetails, wide: true },
          ]} />

          <ReviewSection title="Description & Supporting Media" editLabel="Edit description and supporting media" onEdit={go(4)} rows={[
            { label: "Detailed Grievance Description", value: composeDescription(draft), wide: true },
            { label: "Expected Resolution", value: media.expectedResolution, wide: true },
            { label: "Additional Remarks", value: media.additionalRemarks, wide: true },
            { label: "Evidence Description", value: media.evidenceDescription, wide: true },
          ]}>
            {filesLost && (
              <Alert title="Your files are no longer attached">
                Files are not kept if the page is reloaded. <Link to={STEP4_PATH}>Go to Step 4</Link> to add them again, or submit without them.
              </Alert>
            )}
            {images.length > 0 && <><h4 className="gw-subhead">Uploaded Images</h4>{fileList(images)}</>}
            {videos.length > 0 && <><h4 className="gw-subhead">Uploaded Videos</h4>{fileList(videos)}</>}
            {documents.length > 0 && <><h4 className="gw-subhead">Uploaded Documents</h4>{fileList(documents)}</>}
            {files.length === 0 && !filesLost && <p className="gw-note">No files attached.</p>}
          </ReviewSection>

          <fieldset className="gw-section">
            <legend>Declaration and Consent</legend>
            <label className="gw-check">
              <input type="checkbox" checked={declared.truth} onChange={toggle("truth")} disabled={busy} />
              <span>I hereby declare that the information provided above is true and accurate to the best of my knowledge.</span>
            </label>
            <label className="gw-check">
              <input type="checkbox" checked={declared.review} onChange={toggle("review")} disabled={busy} />
              <span>I confirm that I have reviewed all the information and understand that my grievance will be forwarded to the concerned government department for necessary action.</span>
            </label>
            <p className="gw-note">Your personal information is handled securely and is used only to process and resolve your grievance.</p>
          </fieldset>

          <div className="gw-actions">
            <Button type="button" variant="secondary" disabled={busy} onClick={go(4)}>Previous</Button>
            <Button type="submit" disabled={!canSubmit}>Submit Grievance</Button>
            <Button type="button" variant="secondary" disabled={busy} onClick={() => setConfirmingCancel(true)}>Cancel</Button>
          </div>
          {!canSubmit && <p className="gw-submit-reason" role="status">{submitBlockReason}</p>}
        </form>

        <aside className="gw-aside" aria-label="Review information">
          <div className="gw-aside__note">
            <ShieldCheck size={20} aria-hidden="true" />
            <div>
              <h3>Before you submit</h3>
              <p>Check every section. Use the Edit button on a section to correct it; your other answers are kept. After you submit, you will receive a reference number to track your grievance.</p>
            </div>
          </div>
        </aside>
      </div>

      <ConfirmDialog
        open={confirming}
        title="Confirm Grievance Submission"
        message="Are you sure you want to submit this grievance? Please ensure that all information provided is correct. Once submitted, your grievance will be forwarded for processing."
        error={submitError}
        busy={busy}
        confirmLabel="Confirm & Submit"
        busyLabel={stage || "Submitting…"}
        cancelLabel="Cancel upload"
        allowBusyCancel
        onConfirm={submit}
        onCancel={() => (busy ? cancelUpload() : setConfirming(false))}
      >
        {busy && uploadStates.length > 0 && (
          <ul className="gw-problems" aria-label="Upload progress">
            {uploadStates.map((item) => <li key={`${item.file.name}-${item.file.size}`}>
              {item.file.name}: {item.status === "complete" ? "complete" : item.status === "failed" ? "failed" : `${Math.round(item.progress * 100)}%`}
            </li>)}
          </ul>
        )}
      </ConfirmDialog>
      <ConfirmDialog
        open={confirmingCancel}
        title="Cancel this grievance?"
        message="The information you entered will be discarded and you will return to your dashboard."
        confirmLabel="Yes, cancel"
        cancelLabel="No, continue"
        onConfirm={confirmCancel}
        onCancel={() => setConfirmingCancel(false)}
      />
    </WizardFrame>
  );
}
