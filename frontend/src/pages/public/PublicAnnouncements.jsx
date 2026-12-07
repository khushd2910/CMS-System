import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { Megaphone } from "lucide-react";
import Button from "../../components/ui/Button";
import PortalLayout from "../../components/layout/PortalLayout";
import { announcementService } from "../../services/announcementService";
import { formatDay } from "../../utils/announcements";

const PAGE_SIZE = 20;

export default function PublicAnnouncements() {
  const [page, setPage] = useState(1);
  const [result, setResult] = useState(null);
  const [loading, setLoading] = useState(true);
  const [errorMessage, setErrorMessage] = useState("");

  useEffect(() => {
    let active = true;
    setLoading(true);
    announcementService.active(PAGE_SIZE, page)
      .then((data) => {
        if (!active) return;
        setResult(data);
        setErrorMessage("");
      })
      .catch((error) => {
        if (active) setErrorMessage(error.message || "Announcements could not be loaded.");
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => { active = false; };
  }, [page]);

  const announcements = result?.announcements || [];
  const pagination = result?.pagination;

  return (
    <PortalLayout title="Public Announcements" breadcrumb={[{ label: "Home", to: "/" }, { label: "Announcements" }]}>
      <section className="info-page" aria-labelledby="public-announcements-title">
        <header className="info-hero">
          <h1 className="info-hero__title" id="public-announcements-title">Public Announcements</h1>
          <p className="info-hero__lead">Notices currently published for citizens.</p>
        </header>

        {errorMessage && <p className="ann-public__error" role="alert">{errorMessage}</p>}
        {loading ? (
          <p className="ann-public__empty" role="status">Loading announcements…</p>
        ) : announcements.length ? (
          <ul className="ann-public ann-public--page">
            {announcements.map((item) => (
              <li key={item.id}>
                <details>
                  <summary>
                    <strong>{item.title}</strong>
                    <small>Published {formatDay(item.publishDate)} · Valid until {formatDay(item.expiryDate)}</small>
                  </summary>
                  <p>{item.description}</p>
                </details>
              </li>
            ))}
          </ul>
        ) : (
          <div className="citizen-empty citizen-empty--panel">
            <Megaphone size={24} aria-hidden="true" />
            <p>There are no published announcements at the moment.</p>
          </div>
        )}

        {pagination?.totalPages > 1 && (
          <div className="citizen-pagination" aria-label="Announcement pages">
            <span>{pagination.total} announcement(s)</span>
            <div>
              <Button variant="secondary" type="button" disabled={page <= 1 || loading} onClick={() => setPage((value) => value - 1)}>Previous</Button>
              <span>Page {pagination.page} of {pagination.totalPages}</span>
              <Button variant="secondary" type="button" disabled={page >= pagination.totalPages || loading} onClick={() => setPage((value) => value + 1)}>Next</Button>
            </div>
          </div>
        )}
        <p><Link className="link" to="/">Return to Home</Link></p>
      </section>
    </PortalLayout>
  );
}
