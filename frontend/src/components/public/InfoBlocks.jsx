import { Info } from "lucide-react";
import { REQUIRED_INFORMATION } from "../../config/portalInfo";

// A section with a heading, used on every public page. `id` also drives the in-page contents links.
export function InfoSection({ id, title, icon: Icon, children }) {
  return (
    <section className="info-section" id={id} aria-labelledby={`${id}-heading`}>
      <h2 className="info-section__title" id={`${id}-heading`}>
        {Icon && <Icon size={22} aria-hidden="true" />}
        <span>{title}</span>
      </h2>
      {children}
    </section>
  );
}

// Shows the real value when the organisation has supplied it, otherwise a clearly labelled placeholder.
export function OrgValue({ value, field, label }) {
  if (value) return <>{value}</>;
  return (
    <span className="org-placeholder" role="note">
      <Info size={14} aria-hidden="true" />
      <span>
        <strong>To be provided by the organisation:</strong> {label || REQUIRED_INFORMATION[field] || field}
      </span>
    </span>
  );
}

// A block-level placeholder for whole sections of official text (privacy policy, terms...).
export function OrgPlaceholderBlock({ field, title }) {
  return (
    <div className="org-placeholder org-placeholder--block" role="note">
      <Info size={18} aria-hidden="true" />
      <div>
        <strong>{title || "Official text to be provided by the organisation"}</strong>
        <p>{REQUIRED_INFORMATION[field]}. This page does not contain invented official wording. Until the organisation supplies it, the factual summary above only describes what the portal currently does.</p>
      </div>
    </div>
  );
}

// "On this page" links shown at the top of long pages (Policies).
export function PageContents({ items }) {
  return (
    <nav className="info-toc" aria-label="On this page">
      <p className="info-toc__title">On this page</p>
      <ul>
        {items.map((item) => (
          <li key={item.id}>
            <a href={`#${item.id}`}>{item.label}</a>
          </li>
        ))}
      </ul>
    </nav>
  );
}
