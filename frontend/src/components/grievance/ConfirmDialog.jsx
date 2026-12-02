import { useEffect, useRef } from "react";
import Button from "../ui/Button";

// A small "are you sure?" box built on the native <dialog> element (focus trap and Esc come for free).
export default function ConfirmDialog({ open, title, message, confirmLabel, cancelLabel, onConfirm, onCancel }) {
  const ref = useRef(null);

  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (open && !dialog.open) dialog.showModal();
    if (!open && dialog.open) dialog.close();
  }, [open]);

  return (
    <dialog ref={ref} className="confirm-dialog" aria-labelledby="confirm-dialog-title" onCancel={onCancel}>
      <h2 id="confirm-dialog-title">{title}</h2>
      <p>{message}</p>
      <div className="confirm-dialog__actions">
        <Button type="button" onClick={onConfirm}>{confirmLabel}</Button>
        <Button type="button" variant="secondary" onClick={onCancel}>{cancelLabel}</Button>
      </div>
    </dialog>
  );
}
