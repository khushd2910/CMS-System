import { Check } from "lucide-react";

export const GRIEVANCE_STEPS = [
  "Personal Details",
  "Category & Department",
  "Location Details",
  "Description & Media",
  "Review & Submit",
];

// currentStep is 1-based. Steps before it show as completed (tick), the current step is highlighted,
// and the steps after it stay inactive.
export default function GrievanceStepper({ currentStep = 1 }) {
  const complete = currentStep > GRIEVANCE_STEPS.length;
  return (
    <nav className="grievance-stepper" aria-label="Grievance submission progress">
      <p className="grievance-stepper__current">
        <strong>{complete ? "Submission complete" : `Step ${currentStep} of ${GRIEVANCE_STEPS.length}`}</strong>
        {!complete && <span>{GRIEVANCE_STEPS[currentStep - 1]}</span>}
      </p>
      <ol className="grievance-stepper__list">
        {GRIEVANCE_STEPS.map((label, index) => {
          const number = index + 1;
          const isCurrent = number === currentStep && !complete;
          const isDone = number < currentStep;
          const state = isCurrent ? " grievance-stepper__item--active" : isDone ? " grievance-stepper__item--done" : "";
          return (
            <li key={label} className={`grievance-stepper__item${state}`} aria-current={isCurrent ? "step" : undefined}>
              <span className="grievance-stepper__circle" aria-hidden="true">
                {isDone ? <Check size={16} strokeWidth={3} /> : number}
              </span>
              <span className="grievance-stepper__label">
                <span className="visually-hidden">{`Step ${number} of ${GRIEVANCE_STEPS.length}${isDone ? " (completed)" : ""}: `}</span>
                {label}
              </span>
            </li>
          );
        })}
      </ol>
    </nav>
  );
}
