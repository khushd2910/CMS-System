import { useState } from "react";
import { Download, Printer } from "lucide-react";
import Alert from "./ui/Alert";
import Button from "./ui/Button";
import ConfirmDialog from "./grievance/ConfirmDialog";
import { citizenService } from "../services/citizenService";

const TITLE_MIN = 5, TITLE_MAX = 120, DESC_MIN = 50, DESC_MAX = 2000;

// Everything a citizen may do on ONE of their grievances. The server enforces every rule again:
// edit (status submitted), withdraw (submitted / under review), reopen (resolved), rate (resolved / closed, once),
// request information or a review (while open), receipt (always).
export default function CitizenGrievanceActions({ grievance, onChanged }) {
  const [panel, setPanel] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [text, setText] = useState("");
  // The edit form shows what the citizen has typed, or the grievance's CURRENT title/description until they type.
  // (null = "not edited yet"), so a reload or a staff change can never leave the form showing old text.
  const [titleDraft, setTitleDraft] = useState(null);
  const [descriptionDraft, setDescriptionDraft] = useState(null);
  const title = titleDraft ?? grievance.title;
  const description = descriptionDraft ?? grievance.description;
  const [requestType, setRequestType] = useState("information");
  const [rating, setRating] = useState(0);
  // The "are you sure?" box for Withdraw (replaces the browser's window.confirm).
  const [confirmWithdraw, setConfirmWithdraw] = useState(false);

  const { status } = grievance;
  const withdrawn = Boolean(grievance.withdrawnAt);
  const open = ["submitted", "under_review", "assigned", "in_progress"].includes(status);
  const canEdit = status === "submitted";
  const canWithdraw = ["submitted", "under_review"].includes(status);
  // The server also caps reopens (3 per grievance) and adds a 24-hour cooldown, and explains it if the citizen hits it.
  const canReopen = status === "resolved";
  const canRate = !withdrawn && ["resolved", "closed"].includes(status) && !grievance.feedback?.rating;

  const clearDrafts = () => { setTitleDraft(null); setDescriptionDraft(null); };
  const choose = (name) => { setPanel(panel === name ? "" : name); setError(""); setNotice(""); setText(""); clearDrafts(); };

  async function run(task, success) {
    setBusy(true); setError(""); setNotice("");
    try {
      await task();
      setNotice(success);
      setPanel("");
      setText("");
      clearDrafts();
      await onChanged?.();
    } catch (problem) {
      setError(problem.message || "Something went wrong.");
      // The grievance may have changed under us (409): reload it so the buttons match what the server now allows.
      if (problem.status === 409) await onChanged?.();
    } finally {
      setBusy(false);
    }
  }

  function saveEdit(event) {
    event.preventDefault();
    const t = title.trim(), d = description.trim();
    if (t.length < TITLE_MIN || t.length > TITLE_MAX) return setError(`The title must be ${TITLE_MIN}-${TITLE_MAX} characters.`);
    if (d.length < DESC_MIN || d.length > DESC_MAX) return setError(`The description must be ${DESC_MIN}-${DESC_MAX} characters.`);
    return run(() => citizenService.editGrievance(grievance._id, { title: t, description: d }), "Your grievance was updated.");
  }

  async function downloadReceipt() {
    setBusy(true); setError("");
    try {
      const blob = await citizenService.receipt(grievance._id);
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = `receipt-${grievance.referenceNumber}.pdf`;
      document.body.appendChild(link);
      link.click();
      link.remove();
      URL.revokeObjectURL(url);
    } catch (problem) {
      setError(problem.message || "The receipt could not be downloaded.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="citizen-panel citizen-actions" aria-labelledby="citizen-actions-title">
      <h2 id="citizen-actions-title">Actions</h2>
      {error && <Alert title="Action not completed">{error}</Alert>}
      {notice && <p className="citizen-notice" role="status">{notice}</p>}

      <div className="citizen-actions__buttons">
        <Button type="button" variant="secondary" onClick={downloadReceipt} disabled={busy}><Download size={16} aria-hidden="true" /> Download receipt (PDF)</Button>
        <Button type="button" variant="secondary" onClick={() => window.print()}><Printer size={16} aria-hidden="true" /> Print</Button>
        {canEdit && <Button type="button" variant="secondary" onClick={() => choose("edit")}>Edit grievance</Button>}
        {open && <Button type="button" variant="secondary" onClick={() => choose("request")}>Send a message / request review</Button>}
        {canWithdraw && <Button type="button" variant="secondary" onClick={() => choose("withdraw")}>Withdraw</Button>}
        {canReopen && <Button type="button" variant="secondary" onClick={() => choose("reopen")}>Reopen</Button>}
        {canRate && <Button type="button" variant="secondary" onClick={() => choose("rate")}>Rate the handling</Button>}
      </div>

      {grievance.feedback?.rating && (
        <p className="citizen-note">Your rating: <strong>{grievance.feedback.rating} / 5</strong>{grievance.feedback.comment ? ` — ${grievance.feedback.comment}` : ""}</p>
      )}
      {withdrawn && <p className="citizen-note">You withdrew this grievance.</p>}

      {panel === "edit" && canEdit && (
        <form className="citizen-form" onSubmit={saveEdit}>
          <p className="citizen-profile__hint">You can edit the title and description until staff start reviewing the grievance.</p>
          <label><span>Title</span><input value={title} maxLength={TITLE_MAX} onChange={(e) => setTitleDraft(e.target.value)} /></label>
          <label><span>Description</span><textarea rows={6} value={description} maxLength={DESC_MAX} onChange={(e) => setDescriptionDraft(e.target.value)} /></label>
          <div className="citizen-form__actions"><Button type="submit" loading={busy} loadingText="Saving…">Save changes</Button></div>
        </form>
      )}

      {panel === "request" && (
        <form className="citizen-form" onSubmit={(e) => {
          e.preventDefault();
          if (text.trim().length < 10) return setError("Write at least 10 characters.");
          return run(() => citizenService.sendRequest(grievance._id, { type: requestType, message: text.trim() }), "Your request was sent to the staff.");
        }}>
          <p className="citizen-profile__hint">This does not change the status. It sends your message to the department (or the administrators if none is assigned yet).</p>
          <label><span>Type</span>
            <select value={requestType} onChange={(e) => setRequestType(e.target.value)}>
              <option value="information">Send extra information / ask a question</option>
              <option value="review">Ask the staff to review this case</option>
            </select>
          </label>
          <label><span>Message</span><textarea rows={4} maxLength={1000} value={text} onChange={(e) => setText(e.target.value)} /></label>
          <div className="citizen-form__actions"><Button type="submit" loading={busy} loadingText="Sending…">Send</Button></div>
        </form>
      )}

      {panel === "withdraw" && (
        <form className="citizen-form" onSubmit={(e) => {
          e.preventDefault();
          setConfirmWithdraw(true); // the real withdrawal runs from the dialog's Confirm button
        }}>
          <p className="citizen-profile__hint">A withdrawn grievance is closed and cannot be reopened. Withdrawal is possible only before it is assigned to a department.</p>
          <label><span>Reason (optional)</span><textarea rows={3} maxLength={500} value={text} onChange={(e) => setText(e.target.value)} /></label>
          <div className="citizen-form__actions"><Button type="submit" loading={busy} loadingText="Withdrawing…">Withdraw grievance</Button></div>
        </form>
      )}

      {panel === "reopen" && (
        <form className="citizen-form" onSubmit={(e) => {
          e.preventDefault();
          if (text.trim().length < 10) return setError("Tell us why (at least 10 characters).");
          return run(() => citizenService.reopenGrievance(grievance._id, text.trim()), "Your grievance was reopened.");
        }}>
          <p className="citizen-profile__hint">Use this if the problem was not really solved. The grievance goes back to “in progress”.</p>
          <label><span>Why are you reopening it? <b aria-hidden="true">*</b></span><textarea rows={3} maxLength={1000} value={text} onChange={(e) => setText(e.target.value)} /></label>
          <div className="citizen-form__actions"><Button type="submit" loading={busy} loadingText="Reopening…">Reopen grievance</Button></div>
        </form>
      )}

      {panel === "rate" && (
        <form className="citizen-form" onSubmit={(e) => {
          e.preventDefault();
          if (!rating) return setError("Choose a rating from 1 to 5.");
          return run(() => citizenService.submitFeedback(grievance._id, { rating, comment: text.trim() }), "Thank you for your feedback.");
        }}>
          <fieldset className="citizen-rating">
            <legend>How satisfied are you? <b aria-hidden="true">*</b></legend>
            {[1, 2, 3, 4, 5].map((n) => (
              <label key={n}><input type="radio" name="rating" value={n} checked={rating === n} onChange={() => setRating(n)} /> {n}</label>
            ))}
            <small>1 = very unsatisfied, 5 = very satisfied</small>
          </fieldset>
          <label><span>Comment (optional)</span><textarea rows={3} maxLength={1000} value={text} onChange={(e) => setText(e.target.value)} /></label>
          <div className="citizen-form__actions"><Button type="submit" loading={busy} loadingText="Sending…">Submit feedback</Button></div>
        </form>
      )}

      <ConfirmDialog
        open={confirmWithdraw}
        title="Withdraw this grievance?"
        message="A withdrawn grievance is closed and cannot be reopened. This cannot be undone."
        confirmLabel="Yes, withdraw"
        cancelLabel="Keep grievance"
        onCancel={() => setConfirmWithdraw(false)}
        onConfirm={() => {
          setConfirmWithdraw(false);
          run(() => citizenService.withdrawGrievance(grievance._id, text.trim()), "Your grievance was withdrawn.");
        }}
      />
    </section>
  );
}
