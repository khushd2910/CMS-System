import { useId, useRef, useState } from "react";
import { Upload } from "lucide-react";

// A drag-and-drop box with a "browse files" button. It only hands the chosen files to onFiles;
// the page decides which ones are acceptable.
export default function FileDropZone({ title, hint, accept, icon: Icon = Upload, onFiles, disabled = false }) {
  const inputId = useId();
  const inputRef = useRef(null);
  const [dragging, setDragging] = useState(false);

  function handleDrop(event) {
    event.preventDefault();
    setDragging(false);
    if (disabled) return;
    const dropped = Array.from(event.dataTransfer?.files || []);
    if (dropped.length) onFiles(dropped);
  }

  function handleChange(event) {
    const chosen = Array.from(event.target.files || []);
    event.target.value = ""; // lets the same file be chosen again later
    if (chosen.length) onFiles(chosen);
  }

  return (
    <div
      className={`gw-drop${dragging ? " gw-drop--active" : ""}${disabled ? " gw-drop--disabled" : ""}`}
      onDragOver={(event) => { event.preventDefault(); if (!disabled) setDragging(true); }}
      onDragLeave={() => setDragging(false)}
      onDrop={handleDrop}
    >
      <Icon size={28} aria-hidden="true" />
      <h4 className="gw-drop__title">{title}</h4>
      <p>
        Drag and drop files here or{" "}
        <button type="button" className="gw-drop__browse" disabled={disabled} onClick={() => inputRef.current?.click()}>browse files</button>.
      </p>
      <p className="gw-note">{hint}</p>
      <input id={inputId} ref={inputRef} className="visually-hidden" type="file" multiple accept={accept} tabIndex={-1}
        aria-label={title} disabled={disabled} onChange={handleChange} />
    </div>
  );
}
