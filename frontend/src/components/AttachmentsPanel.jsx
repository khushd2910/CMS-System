import { useCallback, useEffect, useRef, useState } from "react";
import { Eye, FileText, Image as ImageIcon, Paperclip, Trash2, Video } from "lucide-react";
import Alert from "./ui/Alert";
import Button from "./ui/Button";
import ConfirmDialog from "./grievance/ConfirmDialog";
import { attachmentService } from "../services/attachmentService";
import { ATTACHMENT_MUTABLE_STATUSES } from "../utils/grievanceRules";
import { ACCEPT_ATTRIBUTE, ALLOWED_TYPES_SUMMARY, MAX_ATTACHMENTS_PER_GRIEVANCE, checkAttachmentFile, isVideoType, typeLabel } from "../utils/attachmentRules";
import { formatDateTime as formatDate } from "../utils/dateTime";


// Lists the files attached to a grievance and lets the person add or remove them.
//  - canUpload:       show the "add a file" form.
//  - uploadBlockedReason: when set, the form is replaced by this explanation (e.g. the grievance status no longer accepts files).
//  - canDeleteAny:    true for admins (they may delete any file). Everyone else can only delete their own.
//  - currentUserId:   used to decide which files are "their own".
//  - userRole / grievanceStatus: together they decide when the delete button is shown, the same way the server does
//                     (backend deleteAttachment): citizens only while the grievance is "submitted", managers only
//                     while it is still open, admins always.
//  - detailedView:    admin and manager pages: images and documents are listed separately.
// The 5-file limit is shown in every view, and the upload form is replaced by a message once it is reached.
// The BACKEND decides who may really see, add or delete files; these props only decide which buttons to show.
export default function AttachmentsPanel({
  grievanceId, canUpload = false, uploadBlockedReason = "", canDeleteAny = false, currentUserId, detailedView = false,
  userRole = "", grievanceStatus = "", onLoaded,
}) {
  const [attachments, setAttachments] = useState([]);
  const [loading, setLoading] = useState(true);
  const [file, setFile] = useState(null);
  const [uploading, setUploading] = useState(false);
  const [uploadProgress, setUploadProgress] = useState(0); // 0 to 1 while a file is being sent
  const [pendingDelete, setPendingDelete] = useState(null); // the attachment waiting for the citizen to confirm
  const [deletingId, setDeletingId] = useState("");
  const [downloadingId, setDownloadingId] = useState("");
  const [errorMessage, setErrorMessage] = useState("");
  const [notice, setNotice] = useState("");
  const inputRef = useRef(null);

  const load = useCallback(async () => {
    try {
      const result = await attachmentService.list(grievanceId);
      setAttachments(result.attachments || []);
      onLoaded?.(result.pagination?.total ?? (result.attachments || []).length);
      setErrorMessage("");
    } catch (error) {
      setErrorMessage(error.message || "Could not load attachments.");
    } finally {
      setLoading(false);
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps -- onLoaded is a plain callback and must not reload the list
  }, [grievanceId]);

  useEffect(() => {
    setLoading(true);
    load();
  }, [load]);

  function chooseFile(event) {
    const chosen = event.target.files?.[0] || null;
    setNotice("");
    const problem = chosen ? checkAttachmentFile(chosen) : "";
    if (problem) {
      setErrorMessage(problem);
      setFile(null);
      event.target.value = "";
      return;
    }
    setErrorMessage("");
    setFile(chosen);
  }

  async function upload() {
    const problem = checkAttachmentFile(file);
    if (problem) {
      setErrorMessage(problem);
      return;
    }
    setUploading(true);
    setUploadProgress(0);
    setErrorMessage("");
    setNotice("");
    try {
      await attachmentService.upload(grievanceId, file, { onProgress: setUploadProgress });
      setNotice(`${file.name} was uploaded.`);
      setFile(null);
      if (inputRef.current) inputRef.current.value = ""; // clear the file box
      await load();
    } catch (error) {
      setErrorMessage(error.message || "The file could not be uploaded.");
    } finally {
      setUploading(false);
      setUploadProgress(0);
    }
  }

  async function remove(attachment) {
    setDeletingId(attachment._id);
    setErrorMessage("");
    setNotice("");
    try {
      await attachmentService.remove(attachment._id);
      setNotice(`${attachment.fileName} was deleted.`);
      await load();
    } catch (error) {
      setErrorMessage(error.message || "The file could not be deleted.");
    } finally {
      setDeletingId("");
      setPendingDelete(null);
    }
  }

  async function download(attachment) {
    setDownloadingId(attachment._id);
    setErrorMessage("");
    try {
      const blob = await attachmentService.download(attachment._id);
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = attachment.fileName;
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (error) {
      setErrorMessage(error.message || "The file could not be downloaded.");
    } finally {
      setDownloadingId("");
    }
  }

  async function preview(attachment) {
    const canPreview = attachment.fileType?.startsWith("image/")
      || attachment.fileType === "application/pdf"
      || isVideoType(attachment.fileType);
    if (!canPreview) return;
    setDownloadingId(attachment._id);
    setErrorMessage("");
    try {
      const blob = await attachmentService.download(attachment._id);
      const url = URL.createObjectURL(blob);
      const opened = window.open(url, "_blank", "noopener,noreferrer");
      if (!opened) setNotice("Allow pop-ups to preview this attachment.");
      window.setTimeout(() => URL.revokeObjectURL(url), 60000);
    } catch (error) {
      setErrorMessage(error.message || "The file could not be previewed.");
    } finally {
      setDownloadingId("");
    }
  }

  // Mirrors backend deleteAttachment: admin may delete anything; other roles only their own upload, and only
  // while the grievance status allows it (citizen: "submitted" only; manager: while the case is still open).
  const statusAllowsDelete = () => {
    if (canDeleteAny || userRole === "admin") return true;
    if (userRole === "citizen") return grievanceStatus === "submitted";
    if (userRole === "manager") return ATTACHMENT_MUTABLE_STATUSES.includes(grievanceStatus);
    return Boolean(grievanceStatus) && ATTACHMENT_MUTABLE_STATUSES.includes(grievanceStatus);
  };
  const isOwnFile = (attachment) => Boolean(currentUserId) && String(attachment.uploadedBy?._id) === String(currentUserId);
  const canDelete = (attachment) => canDeleteAny || (isOwnFile(attachment) && statusAllowsDelete());
  const hasOwnFiles = attachments.some(isOwnFile);
  const deleteLockedNote = !canDeleteAny && hasOwnFiles && !statusAllowsDelete()
    ? (userRole === "citizen"
      ? "Files can be removed only while the grievance is still in Submitted status."
      : "Files can no longer be removed because this grievance is closed or rejected.")
    : "";

  const limitReached = attachments.length >= MAX_ATTACHMENTS_PER_GRIEVANCE;

  const renderItem = (attachment) => {
    const isImage = attachment.fileType?.startsWith("image/");
    const isVideo = isVideoType(attachment.fileType);
    const Icon = isImage ? ImageIcon : isVideo ? Video : FileText;
    return (
      <li key={attachment._id}>
        <Icon size={20} aria-hidden="true" className="attachments__icon" />
        <div className="attachments__info">
          <button
            type="button"
            className="attachments__download"
            onClick={() => download(attachment)}
            disabled={downloadingId === attachment._id}
          >
            {downloadingId === attachment._id ? "Downloading…" : attachment.fileName}
          </button>
          <small>
            {typeLabel(attachment.fileType)} · {attachment.uploadedBy?.name || "Portal user"}
            {attachment.uploadedBy?.role ? ` (${attachment.uploadedBy.role})` : ""} · {formatDate(attachment.uploadedAt)}
          </small>
        </div>
        {(attachment.fileType?.startsWith("image/")
          || attachment.fileType === "application/pdf"
          || isVideoType(attachment.fileType)) && (
          <button type="button" className="attachments__download" onClick={() => preview(attachment)}
            disabled={downloadingId === attachment._id} aria-label={`Preview ${attachment.fileName}`}>
            <Eye size={15} aria-hidden="true" /> Preview
          </button>
        )}
        {canDelete(attachment) && (
          <button type="button" className="attachments__delete" onClick={() => setPendingDelete(attachment)}
            disabled={deletingId === attachment._id} aria-label={`Delete ${attachment.fileName}`}>
            <Trash2 size={16} aria-hidden="true" />
          </button>
        )}
      </li>
    );
  };

  const images = attachments.filter((attachment) => attachment.fileType?.startsWith("image/"));
  const videos = attachments.filter((attachment) => isVideoType(attachment.fileType));
  const documents = attachments.filter((attachment) => !attachment.fileType?.startsWith("image/") && !isVideoType(attachment.fileType));

  return (
    <section className="attachments" aria-labelledby={`attachments-title-${grievanceId}`}>
      <h2 id={`attachments-title-${grievanceId}`}><Paperclip size={17} aria-hidden="true" /> Attachments</h2>
      {errorMessage && <Alert title="Attachments">{errorMessage}</Alert>}
      {notice && <p className="attachments__notice" role="status">{notice}</p>}

      {!loading && (
        <p className="attachments__count" role="status">
          {attachments.length} of {MAX_ATTACHMENTS_PER_GRIEVANCE} files attached
        </p>
      )}
      {loading ? (
        <p className="attachments__empty" role="status">Loading attachments…</p>
      ) : !attachments.length ? (
        <p className="attachments__empty">No files have been attached yet.</p>
      ) : detailedView ? (
        <>
          {images.length > 0 && (
            <>
              <h3 className="attachments__group">Uploaded images ({images.length})</h3>
              <ul className="attachments__list">{images.map(renderItem)}</ul>
            </>
          )}
          {videos.length > 0 && (
            <>
              <h3 className="attachments__group">Uploaded videos ({videos.length})</h3>
              <ul className="attachments__list">{videos.map(renderItem)}</ul>
            </>
          )}
          {documents.length > 0 && (
            <>
              <h3 className="attachments__group">Supporting documents ({documents.length})</h3>
              <ul className="attachments__list">{documents.map(renderItem)}</ul>
            </>
          )}
        </>
      ) : (
        <ul className="attachments__list">{attachments.map(renderItem)}</ul>
      )}

      {deleteLockedNote && <p className="attachments__blocked" role="note">{deleteLockedNote}</p>}
      {canUpload && (uploadBlockedReason || limitReached) && (
        <p className="attachments__blocked" role="note">
          {uploadBlockedReason || `This grievance already has the maximum of ${MAX_ATTACHMENTS_PER_GRIEVANCE} attachments. Delete one to add another.`}
        </p>
      )}
      {canUpload && !uploadBlockedReason && !limitReached && (
        <div className="attachments__upload">
          <label htmlFor={`attachment-file-${grievanceId}`}>Add a photo, document or video</label>
          <input id={`attachment-file-${grievanceId}`} ref={inputRef} type="file" accept={ACCEPT_ATTRIBUTE} onChange={chooseFile} disabled={uploading} />
          <small>{ALLOWED_TYPES_SUMMARY}, up to 10 MB. Files are malware-scanned before storage.</small>
          {uploading && (
            <div className="attachments__progress" role="status">
              <progress max="1" value={uploadProgress} aria-label="Upload progress" />
              <span>{uploadProgress >= 1 ? "Scanning and storing…" : `Uploading… ${Math.round(uploadProgress * 100)}%`}</span>
            </div>
          )}
          <Button type="button" variant="secondary" loading={uploading} loadingText="Uploading…" disabled={!file} onClick={upload}>
            Upload file
          </Button>
        </div>
      )}

      <ConfirmDialog
        open={Boolean(pendingDelete)}
        title="Delete this file?"
        message={pendingDelete ? `"${pendingDelete.fileName}" will be removed from this grievance. This cannot be undone.` : ""}
        busy={Boolean(pendingDelete) && deletingId === pendingDelete._id}
        confirmLabel="Delete file"
        busyLabel="Deleting…"
        cancelLabel="Keep file"
        onConfirm={() => pendingDelete && remove(pendingDelete)}
        onCancel={() => setPendingDelete(null)}
      />
    </section>
  );
}
