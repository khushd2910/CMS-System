import { useEffect } from "react";
import { Link, useLocation } from "react-router-dom";
import { FileCheck2, Lock, Paperclip, ScrollText, ShieldCheck, Database } from "lucide-react";
import PortalLayout from "../../components/layout/PortalLayout";
import { InfoSection, OrgPlaceholderBlock, OrgValue, PageContents } from "../../components/public/InfoBlocks";
import { PORTAL_INFO } from "../../config/portalInfo";
import { MAX_ATTACHMENTS_PER_GRIEVANCE, MAX_BYTES } from "../../utils/attachmentRules";
import { DESCRIPTION_MAX, DESCRIPTION_MIN, TITLE_MAX, TITLE_MIN } from "../../config/descriptionMedia";

const CONTENTS = [
  { id: "privacy", label: "Privacy Policy" },
  { id: "terms", label: "Terms and Conditions" },
  { id: "guidelines", label: "Grievance submission guidelines" },
  { id: "uploads", label: "Acceptable document uploads" },
  { id: "data-security", label: "Data usage and security" },
];

const maxMb = Math.round(MAX_BYTES / (1024 * 1024));

export default function Policies() {
  const { hash } = useLocation();
  // Links such as /policies#terms: React Router does not scroll to the anchor on its own.
  useEffect(() => {
    if (!hash) return;
    document.getElementById(decodeURIComponent(hash.slice(1)))?.scrollIntoView();
  }, [hash]);

  return (
    <PortalLayout title="Policies">
      <div className="info-page">
        <header className="info-hero">
          <h1 className="info-hero__title">Policies</h1>
          <p className="info-hero__lead">
            How the portal handles your information and what is expected when you use it. Sections marked "to be provided by the organisation" are waiting for official, approved wording.
          </p>
        </header>

        <PageContents items={CONTENTS} />

        <InfoSection id="privacy" title="Privacy Policy" icon={Lock}>
          <h3>What the portal currently collects</h3>
          <ul className="info-list">
            <li>Account details: your name, email address, and address details (state, district, city or taluka, address and PIN code).</li>
            <li>The details you enter in a grievance: title, description, category, incident location and date, and any remarks.</li>
            <li>Documents you attach to a grievance.</li>
            <li>A record that you accepted the terms when you registered, with the date and time.</li>
            <li>Technical details such as your IP address and browser type, used to protect sign-in and to keep a security record of actions.</li>
          </ul>
          <h3>Who can see it</h3>
          <ul className="info-list">
            <li>You can see your own grievances and documents only.</li>
            <li>Portal administrators can see all grievances.</li>
            <li>A department manager can see only the grievances assigned to their own department.</li>
          </ul>
          <OrgPlaceholderBlock field="officialPrivacyPolicy" title="Official privacy policy: to be provided by the organisation" />
          <p className="info-meta"><strong>Data retention period:</strong> <OrgValue value={PORTAL_INFO.dataRetentionPeriod} field="dataRetentionPeriod" /></p>
        </InfoSection>

        <InfoSection id="terms" title="Terms and Conditions" icon={ScrollText}>
          <p>By registering you confirm that you have read and accepted the terms. As the portal works today, you are expected to:</p>
          <ul className="info-list">
            <li>Provide accurate information and keep your account email address under your control.</li>
            <li>Keep your password private and never share one-time codes with anyone.</li>
            <li>Use the portal only to raise genuine grievances about public services.</li>
            <li>Not upload files that you do not have the right to share, or that contain harmful content.</li>
          </ul>
          <OrgPlaceholderBlock field="officialTerms" title="Official terms and conditions: to be provided by the organisation" />
        </InfoSection>

        <InfoSection id="guidelines" title="Grievance submission guidelines" icon={FileCheck2}>
          <ul className="info-list">
            <li>Give your grievance a short, clear title of {TITLE_MIN} to {TITLE_MAX} characters.</li>
            <li>Describe the problem in {DESCRIPTION_MIN} to {DESCRIPTION_MAX} characters: what happened, when, where, and who was affected.</li>
            <li>Choose the category that fits best, and give the location of the incident as precisely as you can.</li>
            <li>Before submitting you must confirm that the details are true and that you have reviewed them.</li>
            <li>Submitting the same form twice does not create a duplicate. Wait for the confirmation page and note your reference number.</li>
            <li>Priority is decided by the portal's authorities, not chosen by the citizen.</li>
            <li>Do not include passwords, one-time codes or bank details in a grievance.</li>
          </ul>
          <p>Ready to file? <Link className="link" to="/citizen/grievances/new">Submit a grievance</Link> (sign-in required).</p>
        </InfoSection>

        <InfoSection id="uploads" title="Acceptable document uploads" icon={Paperclip}>
          <ul className="info-list">
            <li>Accepted file types: JPG, PNG, WEBP, PDF, Word (DOC, DOCX), and video (MP4, WEBM, MOV).</li>
            <li>Maximum size: {maxMb} MB per file.</li>
            <li>Maximum number of files: {MAX_ATTACHMENTS_PER_GRIEVANCE} per grievance.</li>
            <li>The file's content is checked against its type, so a renamed file of another type is refused.</li>
            <li>Files can be added while the grievance is submitted, under review, assigned or in progress. They cannot be added once it is resolved, closed or rejected.</li>
            <li>You can remove a file you uploaded only while the grievance is still at the "submitted" stage.</li>
          </ul>
        </InfoSection>

        <InfoSection id="data-security" title="Data usage and security" icon={ShieldCheck}>
          <h3>How your data is used</h3>
          <p>Your details are used to create your account, route and handle your grievances, show you their status, and send you related notifications and emails.</p>
          <h3>Security measures in place today</h3>
          <ul className="info-list">
            <li>Passwords are stored only in hashed form.</li>
            <li>New accounts must verify their email address with a one-time code.</li>
            <li>Sign-in uses a CAPTCHA, and repeated failed attempts are temporarily blocked.</li>
            <li>Administrators confirm sign-in with an emailed one-time code.</li>
            <li>Signed-in sessions expire automatically, and resetting a password signs you out everywhere.</li>
            <li>Uploaded documents are kept in private storage and opened through short-lived links, only for people allowed to view that grievance.</li>
            <li>Important staff actions, such as assigning a department or changing a status, are written to an audit record.</li>
          </ul>
          <p>
            <Database size={16} aria-hidden="true" className="info-inline-icon" /> For questions about your data, see <Link className="link" to="/contact">Contact Us</Link>.
          </p>
        </InfoSection>
      </div>
    </PortalLayout>
  );
}
