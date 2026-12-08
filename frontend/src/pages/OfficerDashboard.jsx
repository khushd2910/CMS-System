import { useCallback, useEffect, useState } from "react";
import PortalLayout from "../components/layout/PortalLayout";
import Alert from "../components/ui/Alert";
import Button from "../components/ui/Button";
import { officerService } from "../services/officerService";
import { statusLabel } from "../utils/grievanceRules";

export default function OfficerDashboard() {
  const [state, setState] = useState({ loading: true, data: null, error: "" });

  const load = useCallback(async () => {
    setState((current) => ({ ...current, loading: true, error: "" }));
    try {
      setState({ loading: false, data: await officerService.dashboard(), error: "" });
    } catch (error) {
      setState({ loading: false, data: null, error: error.message || "Could not load assigned work." });
    }
  }, []);

  useEffect(() => { load(); }, [load]);

  async function updateStatus(grievance, nextStatus) {
    const remarks = nextStatus === "resolved"
      ? window.prompt("Resolution remarks are required:")
      : "";
    if (nextStatus === "resolved" && !remarks?.trim()) return;
    try {
      await officerService.updateStatus(grievance.id, { status: nextStatus, remarks });
      await load();
    } catch (error) {
      setState((current) => ({ ...current, error: error.message || "Could not update the grievance." }));
    }
  }

  return (
    <PortalLayout title="Officer Dashboard">
      <section className="manager-dashboard">
        <header className="manager-welcome">
          <div className="manager-welcome__text">
            <h1>Officer Dashboard</h1>
            <p>{state.data?.officer?.name || "Assigned officer"}{state.data?.officer?.department?.name ? ` · ${state.data.officer.department.name}` : ""}</p>
          </div>
          <Button type="button" variant="secondary" onClick={load} disabled={state.loading}>Refresh</Button>
        </header>
        {state.error && <Alert title="Officer dashboard">{state.error}</Alert>}
        {state.loading ? (
          <p className="manager-empty" role="status">Loading assigned grievances…</p>
        ) : state.data ? (
          <>
            <div className="mo-cards" aria-label="Assigned work summary">
              <div className="mo-card"><span className="mo-card__text"><strong>{state.data.stats.active}</strong><span>Active cases</span></span></div>
              <div className="mo-card"><span className="mo-card__text"><strong>{state.data.stats.inProgress}</strong><span>In progress</span></span></div>
              <div className="mo-card"><span className="mo-card__text"><strong>{state.data.stats.resolved}</strong><span>Resolved</span></span></div>
            </div>
            {state.data.grievances.length ? (
              <div className="manager-table-wrap">
                <table className="manager-table">
                  <thead><tr><th>Reference</th><th>Title</th><th>Status</th><th>Priority</th><th>Action</th></tr></thead>
                  <tbody>
                    {state.data.grievances.map((grievance) => (
                      <tr key={grievance.id}>
                        <td>{grievance.referenceNumber}</td>
                        <td>{grievance.title}</td>
                        <td>{statusLabel(grievance.status)}</td>
                        <td>{grievance.priority}</td>
                        <td>
                          {grievance.status === "assigned" && (
                            <Button type="button" onClick={() => updateStatus(grievance, "in_progress")}>Start work</Button>
                          )}
                          {grievance.status === "in_progress" && (
                            <Button type="button" onClick={() => updateStatus(grievance, "resolved")}>Resolve</Button>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : <p className="manager-empty">No grievances are currently assigned to you.</p>}
          </>
        ) : null}
      </section>
    </PortalLayout>
  );
}
