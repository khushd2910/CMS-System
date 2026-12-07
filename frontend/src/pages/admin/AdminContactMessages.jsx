import { useCallback, useEffect, useState } from "react";
import Alert from "../../components/ui/Alert";
import Button from "../../components/ui/Button";
import { adminService } from "../../services/adminService";

const PAGE_SIZE = 8;
const STATUSES = ["new", "in_review", "responded", "closed"];
const when = (value) => value ? new Date(value).toLocaleString() : "—";

export default function AdminContactMessages() {
  const [page, setPage] = useState(1);
  const [statusFilter, setStatusFilter] = useState("");
  const [list, setList] = useState({ items: [], pagination: null });
  const [selectedId, setSelectedId] = useState("");
  const [detail, setDetail] = useState(null);
  const [status, setStatus] = useState("new");
  const [response, setResponse] = useState("");
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const loadList = useCallback(async () => {
    setLoading(true);
    try {
      const result = await adminService.contactMessages({
        page,
        limit: PAGE_SIZE,
        ...(statusFilter ? { status: statusFilter } : {}),
      });
      setList(result);
      setError("");
      if (result.items.length === 0 && page > 1) setPage(page - 1);
    } catch (requestError) {
      setError(requestError.message || "Could not load contact messages.");
    } finally {
      setLoading(false);
    }
  }, [page, statusFilter]);

  useEffect(() => { loadList(); }, [loadList]);

  async function openMessage(id) {
    setSelectedId(id);
    setDetail(null);
    setNotice("");
    try {
      const result = await adminService.contactMessage(id);
      setDetail(result.item);
      setStatus(result.item.status);
      setResponse(result.item.adminResponse || "");
      setError("");
    } catch (requestError) {
      setError(requestError.message || "Could not load the selected message.");
    }
  }

  async function saveMessage(event) {
    event.preventDefault();
    if (!detail || busy) return;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const result = await adminService.updateContactMessage(detail._id, { status, response });
      setDetail(result.item);
      setResponse(result.item.adminResponse || "");
      setNotice("Contact message updated.");
      await loadList();
    } catch (requestError) {
      setError(requestError.message || "Could not update the contact message.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="admin-panel contact-inbox" aria-labelledby="contact-inbox-title">
      <div className="admin-panel__heading">
        <div>
          <p className="admin-eyebrow">Public support</p>
          <h2 id="contact-inbox-title">Contact Messages</h2>
        </div>
        <label className="contact-inbox__filter">
          <span>Status</span>
          <select value={statusFilter} onChange={(event) => { setPage(1); setStatusFilter(event.target.value); }}>
            <option value="">All messages</option>
            {STATUSES.map((value) => <option key={value} value={value}>{value.replace("_", " ")}</option>)}
          </select>
        </label>
      </div>
      {error && <Alert title="Contact inbox error">{error}</Alert>}
      {notice && <p className="contact-inbox__notice" role="status">{notice}</p>}
      <div className="contact-inbox__grid">
        <div>
          {loading ? <p className="admin-empty" role="status">Loading messages…</p> : list.items.length ? (
            <ul className="contact-inbox__list">
              {list.items.map((item) => (
                <li key={item._id}>
                  <button type="button" className={selectedId === item._id ? "is-selected" : ""} onClick={() => openMessage(item._id)}>
                    <strong>{item.subject}</strong>
                    <span>{item.name} · {when(item.createdAt)}</span>
                    <small>{item.status.replace("_", " ")}</small>
                  </button>
                </li>
              ))}
            </ul>
          ) : <p className="admin-empty">No contact messages found.</p>}
          {list.pagination?.totalPages > 1 && (
            <div className="admin-pagination">
              <span>Page {page} of {list.pagination.totalPages}</span>
              <div className="admin-pagination__controls">
                <Button type="button" variant="secondary" disabled={page <= 1 || loading} onClick={() => setPage(page - 1)}>Previous</Button>
                <Button type="button" variant="secondary" disabled={page >= list.pagination.totalPages || loading} onClick={() => setPage(page + 1)}>Next</Button>
              </div>
            </div>
          )}
        </div>
        {detail ? (
          <form className="contact-inbox__detail" onSubmit={saveMessage}>
            <h3>{detail.subject}</h3>
            <dl>
              <div><dt>From</dt><dd>{detail.name} · <a href={`mailto:${detail.email}`}>{detail.email}</a></dd></div>
              {detail.mobileNumber && <div><dt>Phone</dt><dd>{detail.mobileNumber}</dd></div>}
              <div><dt>Received</dt><dd>{when(detail.createdAt)}</dd></div>
            </dl>
            <p className="contact-inbox__message">{detail.message}</p>
            <label>
              <span>Response</span>
              <textarea className="field__input" value={response} maxLength={5000} rows={5}
                onChange={(event) => setResponse(event.target.value)} />
            </label>
            <label>
              <span>Status</span>
              <select value={status} onChange={(event) => setStatus(event.target.value)}>
                {STATUSES.map((value) => <option key={value} value={value}>{value.replace("_", " ")}</option>)}
              </select>
            </label>
            <Button type="submit" loading={busy} loadingText="Saving…" disabled={busy}>Save changes</Button>
          </form>
        ) : <p className="admin-empty contact-inbox__empty">Select a message to view its contents.</p>}
      </div>
    </section>
  );
}
