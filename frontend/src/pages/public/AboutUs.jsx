import { Link } from "react-router-dom";
import { Compass, HeartHandshake, Landmark, Target } from "lucide-react";
import PortalLayout from "../../components/layout/PortalLayout";
import { InfoSection, OrgValue } from "../../components/public/InfoBlocks";
import { PORTAL_INFO, PORTAL_NAME } from "../../config/portalInfo";
import { BENEFITS, OBJECTIVES, PURPOSE_TEXT } from "../../config/aboutContent";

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
          <p>{PURPOSE_TEXT}</p>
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
