import { useEffect, useRef } from "react";
import { Lock } from "lucide-react";
import PortalLayout from "../layout/PortalLayout";
import GrievanceStepper from "./GrievanceStepper";

export const DASHBOARD_PATH = "/citizen/dashboard";
const DEFAULT_INTRO =
  "Please provide accurate information about your grievance. Your complaint will be forwarded to the appropriate government department for review and resolution.";

// The part every step of the new-grievance form shares: page frame, heading, security notice and progress bar.
// A step page only supplies its own card as children.
export default function WizardFrame({ currentStep, intro = DEFAULT_INTRO, children }) {
  const headingRef = useRef(null);
  useEffect(() => {
    headingRef.current?.focus();
  }, [currentStep]);

  return (
    <PortalLayout title="Submit New Grievance" breadcrumb={[
      { label: "Home", to: DASHBOARD_PATH },
      { label: "Citizen Dashboard", to: DASHBOARD_PATH },
      { label: "Submit New Grievance" },
    ]}>
      <section className="gw-page" aria-labelledby="gw-title">
        <header className="gw-intro">
          <h1 id="gw-title" ref={headingRef} tabIndex={-1}>Submit New Grievance</h1>
          <p>{intro}</p>
          <p className="visually-hidden" role="status" aria-live="polite">
            {currentStep > 5 ? "Submission complete" : `Step ${currentStep} of 5`}
          </p>
        </header>

        <p className="gw-security">
          <Lock size={18} aria-hidden="true" />
          Your submitted information will be handled securely and used for grievance redressal purposes.
        </p>

        <GrievanceStepper currentStep={currentStep} />
        {children}
      </section>
    </PortalLayout>
  );
}
