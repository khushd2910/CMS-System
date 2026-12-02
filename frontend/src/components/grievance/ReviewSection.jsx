import { Pencil } from "lucide-react";

// One review card: heading, an Edit button that goes back to the step that owns these answers, and label/value rows.
// rows: [{ label, value, wide }]. An empty value shows "Not provided". children: extra content under the rows.
export default function ReviewSection({ title, editLabel, onEdit, rows = [], children }) {
  return (
    <section className="gw-review">
      <header className="gw-review__head">
        <h3>{title}</h3>
        <button type="button" className="gw-file__button" onClick={onEdit} aria-label={editLabel || `Edit ${title}`}>
          <Pencil size={14} aria-hidden="true" /> Edit
        </button>
      </header>
      {rows.length > 0 && (
        <dl className="gw-review__list">
          {rows.map(({ label, value, wide }) => (
            <div key={label} className={wide ? "gw-review__row gw-review__row--wide" : "gw-review__row"}>
              <dt>{label}</dt>
              <dd>{String(value || "").trim() || <span className="gw-review__empty">Not provided</span>}</dd>
            </div>
          ))}
        </dl>
      )}
      {children}
    </section>
  );
}
