import { useEffect, useId, useRef } from "react";
import Button from "../ui/Button";

// A small "are you sure?" box built on the native <dialog> element (focus trap and Esc come for free).
// children: extra content between the message and the buttons (a list of changes, a password box...).
// busy: shows a spinner on the confirm button and blocks closing while something is being sent.
// error: a message shown inside the box (for example "Current password is incorrect.").
export default function ConfirmDialog({
  open, title, message, children, error, busy = false,
  confirmLabel, busyLabel, cancelLabel, onConfirm, onCancel, allowBusyCancel = false,
}) {
  const ref = useRef(null);
  const titleId = useId(); // two boxes can exist on one page, so the id must be unique

  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (open && !dialog.open) dialog.showModal();
    if (!open && dialog.open) dialog.close();
  }, [open]);

  function handleSubmit(event) {
    event.preventDefault();
    if (!busy) onConfirm();
  }

  return (
    <dialog
      ref={ref}
      className="confirm-dialog"
      aria-labelledby={titleId}
      // Esc: let React state decide (the effect above closes the box), so the two never disagree.
      onCancel={(event) => { event.preventDefault(); if (!busy || allowBusyCancel) onCancel(); }}
    >
      <form onSubmit={handleSubmit}>
        <h2 id={titleId}>{title}</h2>
        {message && <p>{message}</p>}
        {children}
        {error && <p className="confirm-dialog__error" role="alert">{error}</p>}
        <div className="confirm-dialog__actions">
          <Button type="submit" loading={busy} loadingText={busyLabel || confirmLabel}>{confirmLabel}</Button>
          <Button type="button" variant="secondary" disabled={busy && !allowBusyCancel} onClick={onCancel}>{cancelLabel}</Button>
        </div>
      </form>
    </dialog>
  );
}
