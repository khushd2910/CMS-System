import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import {
  Bell,
  Building2,
  CheckCircle2,
  Clock3,
  FilePlus2,
  FileText,
  HeartHandshake,
  History,
  LifeBuoy,
  Megaphone,
  Phone,
  Search,
  Target,
  Eye,
} from "lucide-react";
import PortalLayout from "../../components/layout/PortalLayout";
import AnnouncementsPanel from "../../components/public/AnnouncementsPanel";
import { OrgPlaceholderBlock } from "../../components/public/InfoBlocks";
import { useAuth } from "../../context/AuthContext";
import { homePathForRole } from "../../config/auth.config";
import { PORTAL_INFO } from "../../config/portalInfo";
import { BENEFITS, OBJECTIVES, PURPOSE_TEXT } from "../../config/aboutContent";
import { publicService } from "../../services/publicService";

// Public home page of the National Grievance Redressal Portal. Open to everyone (no sign-in).
// Every link goes to a page that already exists. Citizen pages send a visitor to the sign-in page first and then bring
// them back (ProtectedRoute + the login redirect). Numbers come from GET /api/public/stats; nothing is hard-coded.

const SERVICES = [
  { icon: FilePlus2, title: "Submit New Grievance", text: "File a grievance in five guided steps.", to: "/citizen/grievances/new" },
  { icon: Search, title: "Track Grievance", text: "Check the status of a grievance with its reference number.", to: "/citizen/track" },
  { icon: History, title: "My Grievances", text: "See every grievance you have submitted and its history.", to: "/citizen/grievances" },
  { icon: Bell, title: "Notifications", text: "Read updates about your grievances.", to: "/citizen/notifications" },
  { icon: Megaphone, title: "Public Announcements", text: "Read the latest notices published by the portal.", to: "/#announcements", anchor: true },
  { icon: LifeBuoy, title: "Citizen Support", text: "Helpline and help with using the portal.", to: "/contact" },
];

const STEPS = [
  { title: "Register or Login", text: "Create a citizen account with a verified email address, or sign in." },
  { title: "Submit Grievance", text: "Describe the problem, choose the category and location, and attach documents if you have any." },
  { title: "Grievance Reviewed by Department", text: "The grievance is assigned to the concerned department and handled by its manager." },
  { title: "Track Progress and Receive Resolution", text: "Follow every status change in your account until the grievance is resolved." },
];

const STAT_ITEMS = [
  { key: "totalGrievances", label: "Total Grievances", icon: FileText },
  { key: "resolvedGrievances", label: "Resolved Grievances", icon: CheckCircle2 },
  { key: "pendingGrievances", label: "Pending Grievances", icon: Clock3 },
  { key: "departments", label: "Departments", icon: Building2 },
];

const isCount = (value) => typeof value === "number" && Number.isFinite(value) && value >= 0;

function PortalStatistics() {
  const [state, setState] = useState({ status: "loading", data: null });

  useEffect(() => {
    let cancelled = false;
    publicService
      .stats()
      .then((data) => { if (!cancelled) setState({ status: "ready", data }); })
      .catch(() => { if (!cancelled) setState({ status: "error", data: null }); });
    return () => { cancelled = true; };
  }, []);

  return (
    <section className="home-section" aria-labelledby="home-stats-title" aria-busy={state.status === "loading"}>
      <h2 className="home-section__title" id="home-stats-title">Portal Statistics</h2>
      <ul className="home-stats">
        {STAT_ITEMS.map(({ key, label, icon: Icon }) => {
          const value = state.data?.[key];
          return (
            <li className="home-stat" key={key}>
              <span className="home-stat__icon" aria-hidden="true"><Icon size={22} /></span>
              <strong className="home-stat__value">
                {state.status === "ready" && isCount(value) ? value.toLocaleString("en-IN") : "—"}
              </strong>
              <span className="home-stat__label">{label}</span>
            </li>
          );
        })}
      </ul>
      {state.status === "loading" && <p className="home-note" role="status">Loading statistics…</p>}
      {state.status === "error" && <p className="home-note" role="status">Statistics could not be loaded right now.</p>}
    </section>
  );
}

export default function Home() {
  const { status, user } = useAuth();
  const signedInStaff = status === "authenticated" && user?.role && user.role !== "citizen";

  return (
    <PortalLayout title="Home" breadcrumb={[{ label: "Home" }]}>
      <div className="home">
        {/* A. Hero */}
        <section className="home-hero" aria-labelledby="home-hero-title">
          <h1 id="home-hero-title">Your Voice Matters. We Are Here to Resolve.</h1>
          <p>
            Submit your grievances, track their progress and connect with the concerned government departments through a
            transparent and accessible platform.
          </p>
          <div className="home-hero__actions">
            {signedInStaff ? (
              <Link className="btn btn--primary home-btn-light" to={homePathForRole(user.role)}>Go to your dashboard</Link>
            ) : (
              <>
                <Link className="btn btn--primary home-btn-light" to="/citizen/grievances/new">Submit a Grievance</Link>
                <Link className="btn btn--secondary home-btn-outline" to="/citizen/track">Track Your Grievance</Link>
              </>
            )}
          </div>
          {!signedInStaff && status !== "authenticated" && (
            <p className="home-hero__account">
              New to the portal? <Link to="/register">Create a citizen account</Link>
              <span aria-hidden="true"> · </span>
              Already registered? <Link to="/login">Sign in</Link>
            </p>
          )}
        </section>

        {/* B. Important services */}
        <section className="home-section" aria-labelledby="home-services-title">
          <h2 className="home-section__title" id="home-services-title">Important Services</h2>
          <ul className="home-cards">
            {SERVICES.map(({ icon: Icon, title, text, to, anchor }) => (
              <li key={title}>
                {anchor ? (
                  <a className="home-card" href="#announcements">
                    <span className="home-card__icon" aria-hidden="true"><Icon size={24} /></span>
                    <strong>{title}</strong>
                    <span>{text}</span>
                  </a>
                ) : (
                  <Link className="home-card" to={to}>
                    <span className="home-card__icon" aria-hidden="true"><Icon size={24} /></span>
                    <strong>{title}</strong>
                    <span>{text}</span>
                  </Link>
                )}
              </li>
            ))}
          </ul>
        </section>

        {/* C. How it works */}
        <section className="home-section" aria-labelledby="home-steps-title">
          <h2 className="home-section__title" id="home-steps-title">How It Works</h2>
          <ol className="home-steps">
            {STEPS.map((step, index) => (
              <li className="home-step" key={step.title}>
                <span className="home-step__number" aria-hidden="true">{index + 1}</span>
                <strong>{step.title}</strong>
                <span>{step.text}</span>
              </li>
            ))}
          </ol>
        </section>

        {/* D. Portal statistics (real backend counts) */}
        <PortalStatistics />

        {/* E. Latest announcements (server returns only published, in-date, visible-to-everyone ones) */}
        <section className="home-section" id="announcements" aria-label="Latest announcements">
          <AnnouncementsPanel />
        </section>

        {/* F. About the portal */}
        <section className="home-section" aria-labelledby="home-about-title">
          <h2 className="home-section__title" id="home-about-title">About the Portal</h2>
          <div className="home-about">
            <article className="home-about__block">
              <h3><Target size={18} aria-hidden="true" /> Mission</h3>
              <p>{PURPOSE_TEXT}</p>
            </article>
            <article className="home-about__block">
              <h3><Eye size={18} aria-hidden="true" /> Vision</h3>
              <OrgPlaceholderBlock field="officialVision" title="Official vision statement to be provided by the organisation" />
            </article>
            <article className="home-about__block">
              <h3><HeartHandshake size={18} aria-hidden="true" /> Objectives</h3>
              <ul className="info-list">
                {OBJECTIVES.map((item) => <li key={item}>{item}</li>)}
              </ul>
            </article>
            <article className="home-about__block">
              <h3><CheckCircle2 size={18} aria-hidden="true" /> Benefits of Online Grievance Redressal</h3>
              <ul className="info-list">
                {BENEFITS.map((item) => <li key={item.title}><strong>{item.title}.</strong> {item.text}</li>)}
              </ul>
            </article>
          </div>
          <p className="home-note">
            <Link to="/about">Read more about the portal</Link>
          </p>
        </section>

        {/* G. Helpline (the footer below carries About Us / Services / Policies / Contact Us) */}
        <section className="home-helpline" aria-label="Helpline">
          <Phone size={20} aria-hidden="true" />
          <span>Need help? Call the helpline: <a href={`tel:${PORTAL_INFO.helpline}`}><strong>{PORTAL_INFO.helpline}</strong></a>.
            {" "}Other contact details are on the <Link to="/contact">Contact Us</Link> page.</span>
        </section>
      </div>
    </PortalLayout>
  );
}
