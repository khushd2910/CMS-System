import { useEffect, useState } from "react";
import { Eye, FileText, RefreshCw, X } from "lucide-react";
import { formatFileSize } from "../../utils/attachmentRules";
import { isImageFile } from "../../utils/descriptionMedia";

// One chosen file: thumbnail (images) or a document icon, name, size, and Preview / Replace / Remove buttons.
// Replace and Remove only show when their handler is passed (the review page shows the file with Preview only).
// The preview address is created here and released when the item goes away.
export default function PendingFileItem({ file, onRemove, onReplace }) {
  const [url, setUrl] = useState("");
  const image = isImageFile(file);

  useEffect(() => {
    const objectUrl = URL.createObjectURL(file);
    setUrl(objectUrl);
    return () => URL.revokeObjectURL(objectUrl);
  }, [file]);

  return (
    <li className="gw-file">
      <span className="gw-file__thumb" aria-hidden="true">
        {image && url ? <img src={url} alt="" /> : <FileText size={24} />}
      </span>
      <span className="gw-file__info">
        <span className="gw-file__name">{file.name}</span>
        <span className="gw-note">{formatFileSize(file.size)} · {image ? "Image" : "PDF document"}</span>
      </span>
      <span className="gw-file__actions">
        <a className="gw-file__button" href={url || undefined} target="_blank" rel="noopener noreferrer" aria-label={`Preview ${file.name}`}>
          <Eye size={16} aria-hidden="true" /> Preview
        </a>
        {onReplace && (
          <button type="button" className="gw-file__button" onClick={onReplace} aria-label={`Replace ${file.name}`}>
            <RefreshCw size={16} aria-hidden="true" /> Replace
          </button>
        )}
        {onRemove && (
          <button type="button" className="gw-file__button gw-file__button--danger" onClick={onRemove} aria-label={`Remove ${file.name}`}>
            <X size={16} aria-hidden="true" /> Remove
          </button>
        )}
      </span>
    </li>
  );
}
