import { useState } from "react";
import { Link } from "react-router-dom";
import { Search } from "lucide-react";
import Alert from "../../components/ui/Alert";
import Button from "../../components/ui/Button";
import PortalLayout from "../../components/layout/PortalLayout";
import { publicService } from "../../services/publicService";
import { formatDateTime as formatDate } from "../../utils/dateTime";

const label = (status) => String(status || "").replaceAll("_", " ");
const EVENT = {
  created: "Grievance submitted",
  department_assigned: "Assigned to a department",
  withdrawn: "Withdrawn by the citizen",
  reopened: "Reopened",
};

// Track a grievance WITHOUT signing in. Needs the reference number and the e-mail address used for it.
// Only status information comes back (no description, remarks or staff names).
export default function PublicTrack() {
  const [form, setForm] = useState({ referenceNumber: "", email: "" });
  const [result, setResult] = useState(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  async function handleSubmit(event) {
    event.preventDefault();
    if (!form.referenceNumber.trim() || !form.email.trim()) {
      setError("Enter both the reference number and the e-mail address.");
      return;
    }
    setLoading(true); setError(""); setResult(null);
    try {
      setResult(await publicService.track({ referenceNumber: form.referenceNumber, email: form.email }));
    } catch (problem) {
      setError(problem.message || "Could not look up the grievance.");
    } finally {
      setLoading(false);
    }
  }

  const set = (name) => (event) => setForm((current) => ({ ...current, [name]: event.target.value }));

  return (
    <PortalLayout title="Track Grievance" breadcrumb={[{ label: "Home", to: "/" }, { label: "Track Grievance" }]}>
      <section className="citizen-page" aria-labelledby="public-track-title">
        <h1 id="public-track-title">Track your grievance</h1>
        <p>No sign-in needed. Enter the reference number you received and the e-mail address you used. <Link to="/login">Sign in</Link> to see full details.</p>
        <form className="citizen-form" onSubmit={handleSubmit} noValidate>
          <label><span>Reference number <b aria-hidden="true">*</b></span>
            <input value={form.referenceNumber} onChange={set("referenceNumber")} placeholder="GRV-20260101-ABC123" autoComplete="off" />
          </label>
          <label><span>E-mail address used for the grievance <b aria-hidden="true">*</b></span>
            <input type="email" value={form.email} onChange={set("email")} autoComplete="email" />
          </label>
          <div className="citizen-form__actions">
            <Button type="submit" loading={loading} loadingText="Searching…"><Search size={16} aria-hidden="true" /> Track</Button>
          </div>
        </form>
        {error && <Alert title="Grievance not found">{error}</Alert>}
        {result && (
          <section className="citizen-panel" aria-live="polite">
            <h2>{result.referenceNumber}</h2>
            <dl className="citizen-detail-list">
              <div><dt>Title</dt><dd>{result.title}</dd></div>
              <div><dt>Category</dt><dd>{result.category}</dd></div>
              <div><dt>Status</dt><dd><strong>{result.withdrawn ? "withdrawn" : label(result.status)}</strong></dd></div>
              <div><dt>Department</dt><dd>{result.department || "Awaiting assignment"}</dd></div>
              <div><dt>Submitted</dt><dd>{formatDate(result.submittedAt)}</dd></div>
              <div><dt>Last updated</dt><dd>{formatDate(result.updatedAt)}</dd></div>
            </dl>
            {result.history?.length > 0 && (
              <ol className="citizen-timeline">
                {result.history.map((item, index) => (
                  <li key={`${item.at}-${index}`}>
                    <span className="citizen-timeline__dot" aria-hidden="true" />
                    <div>
                      <strong>{EVENT[item.action] || label(item.newStatus)}</strong>
                      <p>{item.oldStatus && item.oldStatus !== "new" ? `Status: ${label(item.oldStatus)} → ${label(item.newStatus)}` : `Status: ${label(item.newStatus)}`}</p>
                      <small>{formatDate(item.at)}</small>
                    </div>
                  </li>
                ))}
              </ol>
            )}
          </section>
        )}
      </section>
    </PortalLayout>
  );
}
