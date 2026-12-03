import { Link } from "react-router-dom";
import { Compass, HeartHandshake, Landmark, Target } from "lucide-react";
import PortalLayout from "../../components/layout/PortalLayout";
import { InfoSection, OrgValue } from "../../components/public/InfoBlocks";
import { PORTAL_INFO, PORTAL_NAME } from "../../config/portalInfo";

const OBJECTIVES = [
  "Give every citizen one clear place to register a grievance with a government service.",
  "Send each grievance to the department responsible for it, and keep a record of who handled it.",
  "Let citizens follow the progress of their grievance without having to visit an office.",
  "Keep the handling of each grievance transparent, with a visible status and a dated history of actions.",
  "Protect personal details and supporting documents, and allow only authorised staff to see them.",
];

const BENEFITS = [
  { title: "One reference number", text: "Every grievance gets a reference number when you submit it. Use it to track the case at any time." },
  { title: "Status you can follow", text: "See whether your grievance is submitted, under review, assigned to a department, in progress, resolved, closed or rejected." },
  { title: "Notifications", text: "Updates on your grievance appear in the portal's notification list, and some updates are also sent to your registered email address." },
  { title: "A record of your cases", text: "Your grievance history stays in your account so you can look back at earlier submissions and outcomes." },
];

export default function AboutUs() {
  return (
    <PortalLayout title="About Us" breadcrumb={[{ label: "Home", to: "/" }, { label: "About Us" }]}>
      <div className="info-page">
        <header className="info-hero">
          <h1 className="info-hero__title">About the {PORTAL_NAME}</h1>
          <p className="info-hero__lead">
            The {PORTAL_NAME} is an online system where citizens can submit complaints about public services, follow what happens to them, and receive updates until the case is resolved.
          </p>
        </header>

        <InfoSection id="introduction" title="Portal introduction" icon={Landmark}>
          <p>
            The portal brings grievance submission, department assignment, status tracking and notifications into a single service. Citizens create an account with a verified email address, describe the problem, choose a category and location, and attach supporting documents if they have any.
          </p>
          <p>
            Grievances are reviewed by portal administrators, assigned to the relevant department, and handled by that department's manager. Citizens see each change of status in their account.
          </p>
          <p className="info-meta">
            <strong>Operated by:</strong> <OrgValue value={PORTAL_INFO.organisationName} field="organisationName" />
          </p>
        </InfoSection>

        <InfoSection id="purpose" title="Purpose of the grievance management system" icon={Compass}>
          <p>
            The purpose of the system is to make it simple and accountable to raise a problem with a public service: the complaint is recorded once, reaches the right department, and stays traceable from submission to closure.
          </p>
        </InfoSection>

        <InfoSection id="objectives" title="Objectives" icon={Target}>
          <ul className="info-list">
            {OBJECTIVES.map((item) => <li key={item}>{item}</li>)}
          </ul>
        </InfoSection>

        <InfoSection id="how-it-helps" title="How the portal helps citizens" icon={HeartHandshake}>
          <div className="info-grid">
            {BENEFITS.map((item) => (
              <article className="info-card" key={item.title}>
                <h3>{item.title}</h3>
                <p>{item.text}</p>
              </article>
            ))}
          </div>
          <p className="info-actions">
            <Link className="link" to="/register">Create an account</Link>
            <span aria-hidden="true"> · </span>
            <Link className="link" to="/login">Citizen sign in</Link>
            <span aria-hidden="true"> · </span>
            <Link className="link" to="/services">View services</Link>
          </p>
        </InfoSection>
      </div>
    </PortalLayout>
  );
}
