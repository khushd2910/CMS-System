import { useEffect, useRef, useState } from "react";
import { Navigate, useNavigate } from "react-router-dom";
import { FileText, Image as ImageIcon, ShieldCheck, Video } from "lucide-react";
import Alert from "../../components/ui/Alert";
import Button from "../../components/ui/Button";
import FormErrorSummary from "../../components/ui/FormErrorSummary";
import WizardFrame, { DASHBOARD_PATH } from "../../components/grievance/WizardFrame";
import ConfirmDialog from "../../components/grievance/ConfirmDialog";
import FileDropZone from "../../components/grievance/FileDropZone";
import PendingFileItem from "../../components/grievance/PendingFileItem";
import { useAuth } from "../../context/AuthContext";
import { useUnloadWarning } from "../../hooks/useUnloadWarning";
import { useGrievanceDraft } from "../../hooks/useGrievanceDraft";
import {
  DESCRIPTION_MAX,
  DESCRIPTION_MIN,
  EVIDENCE_DESCRIPTION_MAX,
  EXPECTED_RESOLUTION_MAX,
  REMARKS_MAX,
} from "../../config/descriptionMedia";
import { ACCEPT_ATTRIBUTE, ALLOWED_TYPES_SUMMARY, MAX_BYTES, MAX_FILES_ON_NEW_GRIEVANCE, checkAttachmentFile } from "../../utils/attachmentRules";
import { isDocumentFile, isImageFile, isVideoFile, validateDescriptionMedia } from "../../utils/descriptionMedia";
import { getPendingFiles, setPendingFiles } from "../../utils/pendingAttachments";
import { STEP1_PATH } from "./NewGrievancePersonalDetails";
import { STEP2_PATH } from "./NewGrievanceCategoryDepartment";
import { STEP3_PATH } from "./NewGrievanceLocationDetails";

export const STEP4_PATH = "/citizen/grievances/new/description";
export const NEXT_STEP_PATH = "/citizen/grievances/new/review";
const DRAFT_KEY = "descriptionMedia";
const MAX_MB = MAX_BYTES / (1024 * 1024);
const sameFile = (a, b) => a.name === b.name && a.size === b.size && a.lastModified === b.lastModified;

// Step 4 of 5: Description & Media.
// The title and incident date are asked in Step 2. This step holds the grievance description (written here, as in the
// wireframe), the remarks, expected resolution, evidence note and files.
//
// Files are NOT uploaded here: the backend can only attach a file to a grievance that already exists, so the chosen
// files wait in memory while the wizard is open (nothing is written to IndexedDB any more) and Step 5
// uploads them right after the grievance is created.
export default function NewGrievanceDescriptionMedia() {
  const navigate = useNavigate();
  const { user } = useAuth();
  const { draft, saveStep, clearDraft } = useGrievanceDraft(user?.id);
  const saved = draft[DRAFT_KEY] || {};

  // Drafts saved before the description moved here still have it under Step 2, so fall back to that.
  const [form, setForm] = useState({
    description: saved.description ?? draft.categoryDepartment?.description ?? "",
    additionalRemarks: saved.additionalRemarks || "",
    expectedResolution: saved.expectedResolution || "",
    evidenceDescription: saved.evidenceDescription || "",
  });
  const [files, setFiles] = useState(() => getPendingFiles(user?.id));
  useUnloadWarning(files.length > 0); // files live in page memory only: warn before a reload would lose them
  const [fileProblems, setFileProblems] = useState([]);
  const [errors, setErrors] = useState({});
  const [confirmingCancel, setConfirmingCancel] = useState(false);
  const leavingRef = useRef(false); // true once the citizen cancelled, so the "earlier steps first" guard stays out of the way
  const replaceInputRef = useRef(null);
  const replaceIndexRef = useRef(-1);
  const refs = {
    description: useRef(null), additionalRemarks: useRef(null),
    expectedResolution: useRef(null), evidenceDescription: useRef(null), files: useRef(null),
  };
  // Evidence is kept only in memory. A saved count lets the page explain when files were lost on reload.
  const [lostFiles] = useState(() => (saved.attachmentCount || 0) > 0 && getPendingFiles(user?.id).length === 0);

  // The waiting files are read synchronously from memory in the useState above, BEFORE the save effect below can run,
  // so there is nothing to restore later and no way for an empty first render to overwrite them.

  // Keep the waiting list in step with what is on screen, so the files survive moving between steps.
  useEffect(() => {
    setPendingFiles(user?.id, files);
  }, [files, user?.id]);

  // Steps 1-3 must be done first (for example if someone opens this address directly).
  if (!leavingRef.current) {
    if (!draft.personalDetails) return <Navigate to={STEP1_PATH} replace />;
    if (!draft.categoryDepartment) return <Navigate to={STEP2_PATH} replace />;
    if (!draft.locationDetails) return <Navigate to={STEP3_PATH} replace />;
  }

  const images = files.filter(isImageFile);
  const videos = files.filter(isVideoFile);
  const documents = files.filter(isDocumentFile);

  function change(event) {
    const { name, value } = event.target;
    setForm((current) => ({ ...current, [name]: value }));
    setErrors((current) => ({ ...current, [name]: "" }));
  }

  // kind is "image", "video" or "document": which box the files were dropped on.
  function problemWith(file, kind) {
    const general = checkAttachmentFile(file);
    if (general) return general;
    if (kind === "image" && !isImageFile(file)) return `${file.name}: this box takes images only. Add documents or videos in the other boxes.`;
    if (kind === "video" && !isVideoFile(file)) return `${file.name}: this box takes videos only (MP4, WEBM or MOV).`;
    if (kind === "document" && !isDocumentFile(file)) return `${file.name}: this box takes PDF and Word files only.`;
    return "";
  }

  function addFiles(incoming, kind) {
    const problems = [];
    const next = [...files];
    for (const file of incoming) {
      const problem = problemWith(file, kind);
      if (problem) { problems.push(problem); continue; }
      if (next.some((item) => sameFile(item, file))) {
        problems.push(`${file.name}: this file is already attached.`);
        continue;
      }
      if (next.length >= MAX_FILES_ON_NEW_GRIEVANCE) {
        problems.push(`You can attach up to ${MAX_FILES_ON_NEW_GRIEVANCE} files.`);
        break;
      }
      next.push(file);
    }
    setFiles(next);
    setFileProblems(problems);
    setErrors((current) => ({ ...current, files: "" }));
  }

  function removeFile(target) {
    setFiles((current) => current.filter((file) => file !== target));
    setFileProblems([]);
  }

  function startReplace(target) {
    replaceIndexRef.current = files.indexOf(target);
    replaceInputRef.current?.click();
  }

  function handleReplace(event) {
    const chosen = event.target.files?.[0];
    event.target.value = "";
    const index = replaceIndexRef.current;
    if (!chosen || index < 0 || !files[index]) return;
    const kind = isImageFile(files[index]) ? "image" : isVideoFile(files[index]) ? "video" : "document";
    const problem = problemWith(chosen, kind);
    if (problem) { setFileProblems([problem]); return; }
    if (files.some((item, i) => i !== index && sameFile(item, chosen))) { setFileProblems([`${chosen.name} is already attached.`]); return; }
    setFiles((current) => current.map((file, i) => (i === index ? chosen : file)));
    setFileProblems([]);
  }

  function saveAll() {
    saveStep(DRAFT_KEY, {
      description: form.description.trim(),
      additionalRemarks: form.additionalRemarks.trim(),
      expectedResolution: form.expectedResolution.trim(),
      evidenceDescription: form.evidenceDescription.trim(),
      attachmentCount: files.length,
      attachmentNames: files.map((file) => file.name),
    });
  }

  function handleSubmit(event) {
    event.preventDefault();
    const found = validateDescriptionMedia(form, files, { validateCore: false, validateDescription: true });
    setErrors(found);
    const firstInvalid = ["description", "additionalRemarks", "expectedResolution", "evidenceDescription", "files"].find((field) => found[field]);
    if (firstInvalid) {
      refs[firstInvalid].current?.focus();
      return;
    }
    saveAll();
    navigate(NEXT_STEP_PATH);
  }

  // Going back keeps what was typed, without checking it: the person is not finished yet.
  function handlePrevious() {
    saveAll();
    navigate(STEP3_PATH);
  }

  function confirmCancel() {
    leavingRef.current = true;
    clearDraft();
    navigate(DASHBOARD_PATH);
  }

  const invalid = (field) => (errors[field] ? "true" : undefined);
  const describedBy = (field, extra) => [errors[field] ? `gw-${field}-error` : null, extra].filter(Boolean).join(" ") || undefined;
  const fieldError = (field) => errors[field] && <p className="gw-error" id={`gw-${field}-error`} role="alert">{errors[field]}</p>;
  const counter = (value, max, extra = "") => (
    <p className={`gw-note gw-counter${value.length >= max ? " gw-counter--full" : ""}`} id={extra || undefined}>{value.length}/{max} characters</p>
  );
  const list = (items) => items.length > 0 && (
    <ul className="gw-files">
      {items.map((file) => (
        <PendingFileItem key={`${file.name}-${file.size}-${file.lastModified}`} file={file}
          onRemove={() => removeFile(file)} onReplace={() => startReplace(file)} />
      ))}
    </ul>
  );

  return (
    <WizardFrame currentStep={4}>
      <div className="gw-card">
        <form className="gw-form" onSubmit={handleSubmit} noValidate aria-labelledby="gw-form-title">
          <h2 id="gw-form-title">Grievance Description</h2>
          <FormErrorSummary errors={errors} />

          <fieldset className="gw-section">
            <legend>Complaint Information</legend>
            <div className="gw-grid">
              <div className="gw-field gw-field--wide">
                <label htmlFor="gw-description">Grievance Description <b aria-hidden="true">*</b></label>
                <textarea id="gw-description" name="description" ref={refs.description} rows={8} maxLength={DESCRIPTION_MAX}
                  value={form.description} onChange={change}
                  placeholder="Explain your problem in detail: what happened, where and since when it has been happening, who is affected, any application or reference number, and anything you have already done to resolve it."
                  aria-required="true" aria-invalid={invalid("description")} aria-describedby={describedBy("description", "gw-description-count")} />
                {fieldError("description")}
                {counter(form.description, DESCRIPTION_MAX, "gw-description-count")}
                <p className="gw-note">Minimum {DESCRIPTION_MIN} characters.</p>
              </div>

              <div className="gw-field gw-field--wide">
                <label htmlFor="gw-additionalRemarks">Additional Remarks</label>
                <textarea id="gw-additionalRemarks" name="additionalRemarks" ref={refs.additionalRemarks} rows={3} maxLength={REMARKS_MAX}
                  value={form.additionalRemarks} onChange={change} placeholder="Anything else that may be relevant to your complaint."
                  aria-invalid={invalid("additionalRemarks")} aria-describedby={describedBy("additionalRemarks")} />
                {fieldError("additionalRemarks")}
                {counter(form.additionalRemarks, REMARKS_MAX)}
              </div>

              <div className="gw-field gw-field--wide">
                <label htmlFor="gw-expectedResolution">Expected Resolution</label>
                <textarea id="gw-expectedResolution" name="expectedResolution" ref={refs.expectedResolution} rows={3} maxLength={EXPECTED_RESOLUTION_MAX}
                  value={form.expectedResolution} onChange={change} placeholder="What action or resolution do you expect from the concerned department?"
                  aria-invalid={invalid("expectedResolution")} aria-describedby={describedBy("expectedResolution")} />
                {fieldError("expectedResolution")}
                {counter(form.expectedResolution, EXPECTED_RESOLUTION_MAX)}
              </div>
            </div>
          </fieldset>

          <fieldset className="gw-section">
            <legend>Upload Supporting Documents &amp; Evidence</legend>

            <div className="gw-guidelines">
              <h4>Upload guidelines</h4>
              <ul>
                <li>Upload only documents related to your grievance.</li>
                <li>Make sure photographs and documents are clear and readable.</li>
                <li>Do not upload unrelated or sensitive personal information.</li>
                <li>Accepted: {ALLOWED_TYPES_SUMMARY}, up to {MAX_MB} MB each.</li>
                <li>You can attach up to {MAX_FILES_ON_NEW_GRIEVANCE} files in total.</li>
              </ul>
            </div>

            {lostFiles && files.length === 0 && (
              <Alert title="Please add your files again">Files are not kept if the page is reloaded. Add them again below.</Alert>
            )}
            {fileProblems.length > 0 && (
              <Alert title="Some files were not added">
                {fileProblems.map((message) => <span key={message} style={{ display: "block" }}>{message}</span>)}
              </Alert>
            )}

            <div className="gw-drops">
              <FileDropZone title="Upload Images / Photographs" icon={ImageIcon} accept=".jpg,.jpeg,.png,.webp,image/jpeg,image/png,image/webp"
                hint={`JPG, PNG or WEBP, up to ${MAX_MB} MB each`} onFiles={(incoming) => addFiles(incoming, "image")}
                disabled={files.length >= MAX_FILES_ON_NEW_GRIEVANCE} />
              <FileDropZone title="Upload Supporting Documents" icon={FileText} accept=".pdf,.doc,.docx,application/pdf,application/msword,application/vnd.openxmlformats-officedocument.wordprocessingml.document"
                hint={`PDF, DOC or DOCX, up to ${MAX_MB} MB each`} onFiles={(incoming) => addFiles(incoming, "document")}
                disabled={files.length >= MAX_FILES_ON_NEW_GRIEVANCE} />
              <FileDropZone title="Upload Videos" icon={Video} accept=".mp4,.webm,.mov,video/mp4,video/webm,video/quicktime"
                hint={`MP4, WEBM or MOV, up to ${MAX_MB} MB each`} onFiles={(incoming) => addFiles(incoming, "video")}
                disabled={files.length >= MAX_FILES_ON_NEW_GRIEVANCE} />
            </div>

            <p className="gw-count" ref={refs.files} tabIndex={-1} role="status">
              {files.length} of {MAX_FILES_ON_NEW_GRIEVANCE} files attached
            </p>
            {fieldError("files")}
            {images.length > 0 && <><h4 className="gw-subhead">Images</h4>{list(images)}</>}
            {videos.length > 0 && <><h4 className="gw-subhead">Videos</h4>{list(videos)}</>}
            {documents.length > 0 && <><h4 className="gw-subhead">Documents</h4>{list(documents)}</>}
            <input ref={replaceInputRef} className="visually-hidden" type="file" tabIndex={-1} aria-hidden="true"
              accept={ACCEPT_ATTRIBUTE} onChange={handleReplace} />

            <div className="gw-field">
              <label htmlFor="gw-evidenceDescription">Document / Evidence Description</label>
              <textarea id="gw-evidenceDescription" name="evidenceDescription" ref={refs.evidenceDescription} rows={2} maxLength={EVIDENCE_DESCRIPTION_MAX}
                value={form.evidenceDescription} onChange={change} placeholder="Explain what the uploaded files show."
                aria-invalid={invalid("evidenceDescription")} aria-describedby={describedBy("evidenceDescription")} />
              {fieldError("evidenceDescription")}
              {counter(form.evidenceDescription, EVIDENCE_DESCRIPTION_MAX)}
            </div>
            <p className="gw-note">Your files are sent when you submit the grievance in the last step.</p>
          </fieldset>

          <div className="gw-actions">
            <Button type="button" variant="secondary" onClick={handlePrevious}>Previous</Button>
            <Button type="submit">Save &amp; Proceed</Button>
            <Button type="button" variant="secondary" onClick={() => setConfirmingCancel(true)}>Cancel</Button>
          </div>
        </form>

        <aside className="gw-aside" aria-label="Supporting evidence information">
          <div className="gw-aside__note">
            <ShieldCheck size={20} aria-hidden="true" />
            <div>
              <h3>Supporting Evidence</h3>
              <p>Attaching relevant photographs or documents can help the concerned department understand your grievance and take appropriate action.</p>
            </div>
          </div>
        </aside>
      </div>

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
