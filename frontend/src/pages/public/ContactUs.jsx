import { useState } from "react";
import { Link } from "react-router-dom";
import { Clock, LifeBuoy, Mail, MapPin, Phone, UserCheck } from "lucide-react";
import PortalLayout from "../../components/layout/PortalLayout";
import { InfoSection, OrgValue } from "../../components/public/InfoBlocks";
import Alert from "../../components/ui/Alert";
import Button from "../../components/ui/Button";
import TextField from "../../components/ui/TextField";
import { PORTAL_INFO } from "../../config/portalInfo";
import { publicService } from "../../services/publicService";

const HELP_TOPICS = [
  { title: "I cannot sign in", text: "Check that you are using the registered email address. If you forgot your password, use the reset link.", to: "/forgot-password", action: "Reset password" },
  { title: "I did not get my verification code", text: "Codes are valid for 10 minutes. Request a new one from the verification page. Check your spam folder too.", to: "/verify-email", action: "Verification page" },
  { title: "I want to check my grievance", text: "Use your grievance reference number to see the current status.", to: "/citizen/track", action: "Track a grievance" },
  { title: "I need to file a grievance", text: "Sign in and follow the five guided steps.", to: "/citizen/grievances/new", action: "Submit a grievance" },
];

export default function ContactUs() {
  const [form, setForm] = useState({ name: "", email: "", mobileNumber: "", subject: "", message: "" });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  function updateField(event) {
    setForm((current) => ({ ...current, [event.target.name]: event.target.value }));
    setError("");
    setNotice("");
  }

  async function submit(event) {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const result = await publicService.submitContactMessage(form);
      setForm({ name: "", email: "", mobileNumber: "", subject: "", message: "" });
      setNotice(result.message || "Your message has been received.");
    } catch (requestError) {
      setError(requestError.message || "Could not send your message. Please try again later.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <PortalLayout title="Contact Us" breadcrumb={[{ label: "Home", to: "/" }, { label: "Contact Us" }]}>
      <div className="info-page">
        <header className="info-hero">
          <h1 className="info-hero__title">Contact Us</h1>
          <p className="info-hero__lead">How to reach the grievance cell and where to get help with using the portal.</p>
        </header>

        <InfoSection id="contact-information" title="Contact information" icon={Phone}>
          <dl className="info-details">
            <div>
              <dt><Phone size={16} aria-hidden="true" /> Helpline</dt>
              <dd><OrgValue value={PORTAL_INFO.helpline} field="helpline" /></dd>
            </div>
            <div>
              <dt><Phone size={16} aria-hidden="true" /> Support telephone</dt>
              <dd><OrgValue value={PORTAL_INFO.supportPhone} field="supportPhone" /></dd>
            </div>
            <div>
              <dt><Mail size={16} aria-hidden="true" /> Support email</dt>
              <dd><OrgValue value={PORTAL_INFO.supportEmail} field="supportEmail" /></dd>
            </div>
            <div>
              <dt><MapPin size={16} aria-hidden="true" /> Postal address</dt>
              <dd><OrgValue value={PORTAL_INFO.postalAddress} field="postalAddress" /></dd>
            </div>
            <div>
              <dt><Clock size={16} aria-hidden="true" /> Office / helpline hours</dt>
              <dd><OrgValue value={PORTAL_INFO.officeHours} field="officeHours" /></dd>
            </div>
            <div>
              <dt><UserCheck size={16} aria-hidden="true" /> Grievance officer / nodal authority</dt>
              <dd><OrgValue value={PORTAL_INFO.grievanceOfficer} field="grievanceOfficer" /></dd>
            </div>
          </dl>
        </InfoSection>

        <InfoSection id="support" title="Support information" icon={LifeBuoy}>
          <div className="info-grid">
            {HELP_TOPICS.map((topic) => (
              <article className="info-card" key={topic.title}>
                <h3>{topic.title}</h3>
                <p>{topic.text}</p>
                <Link className="info-card__link" to={topic.to}>{topic.action}</Link>
              </article>
            ))}
          </div>
          <h3>When you contact support</h3>
          <ul className="info-list">
            <li>Quote your grievance reference number if the question is about a grievance.</li>
            <li>Never share your password or a one-time code, including with support staff.</li>
          </ul>
        </InfoSection>

        <InfoSection id="message" title="Send a message" icon={Mail}>
          <p>Use this form for questions about the portal. Do not include passwords, verification codes, or sensitive personal information.</p>
          {error && <Alert title="Message not sent">{error}</Alert>}
          {notice && <p className="contact-form__notice" role="status">{notice}</p>}
          <form className="contact-form" onSubmit={submit}>
            <TextField id="contact-name" name="name" label="Full name" required maxLength={100}
              autoComplete="name" value={form.name} onChange={updateField} readOnly={busy} />
            <TextField id="contact-email" name="email" label="Email address" required type="email" maxLength={254}
              autoComplete="email" value={form.email} onChange={updateField} readOnly={busy} />
            <TextField id="contact-mobile" name="mobileNumber" label="Phone number (optional)" type="tel" maxLength={20}
              autoComplete="tel" value={form.mobileNumber} onChange={updateField} readOnly={busy} />
            <TextField id="contact-subject" name="subject" label="Subject" required maxLength={150}
              value={form.subject} onChange={updateField} readOnly={busy} />
            <label className="contact-form__message" htmlFor="contact-message">
              <span className="field__label">Message <span className="field__required" aria-hidden="true">*</span></span>
              <textarea id="contact-message" className="field__input" name="message" required maxLength={5000} rows={6}
                value={form.message} onChange={updateField} readOnly={busy} />
            </label>
            <Button type="submit" loading={busy} loadingText="Sending…" disabled={busy}>Send message</Button>
          </form>
        </InfoSection>
      </div>
    </PortalLayout>
  );
}
