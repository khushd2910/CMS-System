import { Link } from "react-router-dom";
import { Bell, FilePlus2, History, ListChecks, Search, UserRound } from "lucide-react";
import PortalLayout from "../../components/layout/PortalLayout";
import { InfoSection } from "../../components/public/InfoBlocks";
import { CATEGORIES } from "../../config/grievanceCategories";
import { DESCRIPTION_MAX, DESCRIPTION_MIN, TITLE_MAX, TITLE_MIN } from "../../config/descriptionMedia";
import { ALLOWED_TYPES, MAX_FILES_ON_NEW_GRIEVANCE, MAX_BYTES } from "../../utils/attachmentRules";

const FILE_TYPE_NAMES = {
  "image/jpeg": "JPG",
  "image/png": "PNG",
  "image/webp": "WEBP",
  "application/pdf": "PDF",
};

// Every service below exists in the portal today; the links go to the real pages.
// Pages for signed-in citizens send visitors to the sign-in page first and then bring them back.
const SERVICES = [
  {
    icon: FilePlus2,
    title: "Submit a grievance",
    text: "File a new grievance in five guided steps: personal details, category and department, location, description with optional documents, and a final review.",
    to: "/citizen/grievances/new",
    action: "Submit a grievance",
  },
  {
    icon: Search,
    title: "Track grievance status",
    text: "Enter your grievance reference number to see its current status and latest update.",
    to: "/citizen/track",
    action: "Track a grievance",
  },
  {
    icon: History,
    title: "View grievance history",
    text: "See every grievance you have submitted, with its status, and open any of them for the full timeline of actions.",
    to: "/citizen/grievances",
    action: "Open my grievances",
  },
  {
    icon: Bell,
    title: "Receive notifications",
    text: "Get an in-portal notification whenever your grievance is submitted or its status changes, with unread updates shown on your dashboard.",
    to: "/citizen/notifications",
    action: "Open notifications",
  },
  {
    icon: UserRound,
    title: "Manage your profile",
    text: "Keep your name and address up to date and change your registered email address after verifying the new one.",
    to: "/citizen/profile",
    action: "Open my profile",
  },
];

export default function Services() {
  return (
    <PortalLayout title="Services" breadcrumb={[{ label: "Home", to: "/" }, { label: "Services" }]}>
      <div className="info-page">
        <header className="info-hero">
          <h1 className="info-hero__title">Services</h1>
          <p className="info-hero__lead">
            What you can do on the portal. Services for citizens need a signed-in account; you will be asked to sign in first and then returned to the page you chose.
          </p>
        </header>

        <InfoSection id="citizen-services" title="Citizen services" icon={ListChecks}>
          <div className="info-grid">
            {SERVICES.map(({ icon: Icon, title, text, to, action }) => (
              <article className="info-card info-card--service" key={title}>
                <span className="info-card__icon" aria-hidden="true"><Icon size={24} /></span>
                <h3>{title}</h3>
                <p>{text}</p>
                <Link className="info-card__link" to={to}>{action}</Link>
              </article>
            ))}
          </div>
        </InfoSection>

        <InfoSection id="categories" title="Grievance categories you can use" icon={ListChecks}>
          <p>The submission form currently offers these categories. Each is matched to a responsible department when your grievance is reviewed.</p>
          <ul className="info-chips">
            {CATEGORIES.map((category) => <li key={category}>{category}</li>)}
          </ul>
        </InfoSection>

        <InfoSection id="submission-guidelines" title="Grievance submission guidelines" icon={FilePlus2}>
          <ul className="info-list">
            <li>Use a clear title of {TITLE_MIN}–{TITLE_MAX} characters and describe the issue in {DESCRIPTION_MIN}–{DESCRIPTION_MAX} characters.</li>
            <li>Select the district and city or taluka where the incident occurred, not your home location unless they are the same.</li>
            <li>Attach up to {MAX_FILES_ON_NEW_GRIEVANCE} {ALLOWED_TYPES.map((type) => FILE_TYPE_NAMES[type]).join(", ")} files, no larger than {Math.round(MAX_BYTES / (1024 * 1024))} MB each.</li>
            <li>Include only supporting material relevant to the grievance and avoid uploading unrelated personal information.</li>
            <li>Review the entered details before accepting both declarations and submitting.</li>
          </ul>
          <p className="info-meta">The portal does not promise a specific resolution timeframe. You can follow status changes from your account.</p>
        </InfoSection>

        <InfoSection id="getting-started" title="Getting started" icon={UserRound}>
          <ol className="info-steps">
            <li><Link className="link" to="/register">Create an account</Link> with your email address and confirm it with the six-digit code we email you.</li>
            <li><Link className="link" to="/login">Sign in</Link> as a citizen.</li>
            <li>Submit your grievance and note the reference number shown at the end.</li>
            <li>Follow the progress from your dashboard, the tracking page or your notifications.</li>
          </ol>
          <p className="info-meta">Need help? See <Link className="link" to="/contact">Contact Us</Link>.</p>
        </InfoSection>
      </div>
    </PortalLayout>
  );
}
