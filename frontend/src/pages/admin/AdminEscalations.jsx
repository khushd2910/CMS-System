import { useEffect, useState } from "react";
import Alert from "../../components/ui/Alert";
import Button from "../../components/ui/Button";
import { adminService } from "../../services/adminService";

export default function AdminEscalations() {
  const [items, setItems] = useState([]);
  const [page, setPage] = useState(1);
  const [pagination, setPagination] = useState(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  useEffect(() => {
    let current = true;
    setLoading(true);
    adminService.escalations({ page, limit: 20 }).then((result) => {
      if (!current) return;
      setItems(result.items || []); setPagination(result.pagination); setError("");
    }).catch((err) => { if (current) setError(err.message || "Could not load escalations."); })
      .finally(() => { if (current) setLoading(false); });
    return () => { current = false; };
  }, [page]);
  return <section className="admin-module"><header className="admin-module__header"><div><p className="admin-eyebrow">Grievance oversight</p><h1 className="admin-module__title">Escalation Management</h1><p className="admin-module__subtitle">Review manager-submitted escalation records. This view is read-only; escalation records do not change grievance status.</p></div></header>
    {error && <Alert title="Escalations unavailable">{error}</Alert>}
    {loading ? <p className="admin-empty">Loading escalations…</p> : items.length ? <div className="admin-table-wrap"><table className="admin-table"><thead><tr><th>Grievance</th><th>Department</th><th>Current status</th><th>Priority</th><th>Escalated by</th><th>Date</th><th>Remarks</th></tr></thead><tbody>{items.map((item) => <tr key={item.id}><td><strong>{item.referenceNumber || "Grievance"}</strong><span className="admin-table__sub">{item.title}</span></td><td>{item.department}</td><td>{String(item.status || "").replaceAll("_", " ")}</td><td>{item.priority}</td><td>{item.escalatedBy}</td><td>{item.escalatedAt ? new Date(item.escalatedAt).toLocaleString() : "—"}</td><td>{item.remarks}</td></tr>)}</tbody></table></div> : <p className="admin-empty">No escalations have been recorded.</p>}
    {pagination?.totalPages > 1 && <div className="admin-pagination"><span>Page {page} of {pagination.totalPages}</span><div className="admin-pagination__controls"><Button variant="secondary" disabled={page <= 1 || loading} onClick={() => setPage((p) => p - 1)}>Previous</Button><Button variant="secondary" disabled={page >= pagination.totalPages || loading} onClick={() => setPage((p) => p + 1)}>Next</Button></div></div>}
  </section>;
}
