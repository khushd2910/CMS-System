import { useEffect, useState } from "react";
import { Megaphone } from "lucide-react";
import { Link } from "react-router-dom";
import { announcementService } from "../../services/announcementService";
import { formatDay } from "../../utils/announcements";

// "Public Announcements": what the administrators have published that is live today for the signed-in person.
// The server decides which ones that is (All Citizens for everybody; a manager also gets their own department's).
// Text is shown as plain text, so nothing typed into an announcement can run as markup.
export default function AnnouncementsPanel({ className = "", limit = 5, showViewAll = true }) {
  const [state, setState] = useState({ status: "loading", items: [] });

  useEffect(() => {
    let cancelled = false;
    announcementService.active(limit)
      .then((result) => { if (!cancelled) setState({ status: "ready", items: result.announcements || [] }); })
      .catch(() => { if (!cancelled) setState({ status: "error", items: [] }); });
    return () => { cancelled = true; };
  }, [limit]);

  return (
    <section className={`ann-public ${className}`.trim()} aria-labelledby="ann-public-title">
      <div className="ann-public__heading">
        <h2 id="ann-public-title"><Megaphone size={19} aria-hidden="true" /> Public Announcements</h2>
        {showViewAll && <Link to="/announcements">View all announcements</Link>}
      </div>
      {state.status === "loading" && <p className="ann-public__empty" role="status">Loading announcements…</p>}
      {state.status === "error" && <p className="ann-public__empty">Announcements could not be loaded right now.</p>}
      {state.status === "ready" && state.items.length === 0 && <p className="ann-public__empty">There are no announcements at the moment.</p>}
      {state.items.length > 0 && (
        <ul>
          {state.items.map((item) => (
            <li key={item.id}>
              <details>
                <summary>
                  <strong>{item.title}</strong>
                  {item.audience === "department" && <span className="ann-public__tag">{item.audienceLabel}</span>}
                  <small>Valid until {formatDay(item.expiryDate)}</small>
                </summary>
                <p>{item.description}</p>
                <small>Published {formatDay(item.publishDate)}</small>
              </details>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
