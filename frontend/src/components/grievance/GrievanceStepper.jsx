export const GRIEVANCE_STEPS = [
  "Personal Details",
  "Category & Department",
  "Location Details",
  "Description & Media",
  "Review & Submit",
];

// currentStep is 1-based. Only the current step is highlighted; the rest stay inactive.
export default function GrievanceStepper({ currentStep = 1 }) {
  return (
    <nav className="grievance-stepper" aria-label="Grievance submission progress">
      <ol className="grievance-stepper__list">
        {GRIEVANCE_STEPS.map((label, index) => {
          const number = index + 1;
          const isCurrent = number === currentStep;
          return (
            <li
              key={label}
              className={`grievance-stepper__item${isCurrent ? " grievance-stepper__item--active" : ""}`}
              aria-current={isCurrent ? "step" : undefined}
            >
              <span className="grievance-stepper__circle" aria-hidden="true">{number}</span>
              <span className="grievance-stepper__label">
                <span className="visually-hidden">{`Step ${number} of ${GRIEVANCE_STEPS.length}: `}</span>
                {label}
              </span>
            </li>
          );
        })}
      </ol>
    </nav>
  );
}
