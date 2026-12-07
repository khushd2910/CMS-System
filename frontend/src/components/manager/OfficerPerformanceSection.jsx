import { useCallback, useEffect, useState } from "react";
import { Download } from "lucide-react";
import Alert from "../ui/Alert";
import Button from "../ui/Button";
import { managerService } from "../../services/managerService";

// Department Manager > Reports > Officer-wise Performance and Workload Distribution.
// Real officer assignment records of the manager's own department only (the server decides the department).
// Every figure is defined by the server (`definitions`) and shown below the table; nothing is scored or estimated here.

const ACTIVE_COLOR = "#e09124";
const COMPLETED_COLOR = "#2b8a61";

const rateText = (rate) => (rate === null || rate === undefined ? "N/A" : `${rate}%`);

function WorkloadChart({ officers }) {
  const maxTotal = Math.max(1, ...officers.map((officer) => officer.activeCases + officer.completedCases));
  const nothing = officers.every((officer) => officer.activeCases + officer.completedCases === 0);
  if (nothing) return <p className="manager-empty">No Active or Completed cases are assigned to the listed officers.</p>;
  return (
    <>
      <ul className="officer-bars" aria-label="Officer workload distribution">
        {officers.map((officer) => {
          const total = officer.activeCases + officer.completedCases;
          return (
            <li key={officer.id}>
              <div className="officer-bars__row">
                <span className="officer-bars__label">{officer.name}</span>
                <span className="officer-bars__count">
                  {officer.activeCases} active · {officer.completedCases} completed
                </span>
              </div>
              <div
                className="officer-bars__track"
                role="img"
                aria-label={`${officer.name}: ${officer.activeCases} active and ${officer.completedCases} completed cases`}
              >
                <span style={{ width: `${(officer.activeCases / maxTotal) * 100}%`, backgroundColor: ACTIVE_COLOR }} title={`Active: ${officer.activeCases}`} />
                <span style={{ width: `${(officer.completedCases / maxTotal) * 100}%`, backgroundColor: COMPLETED_COLOR }} title={`Completed: ${officer.completedCases}`} />
              </div>
              {total === 0 && <span className="officer-bars__none">No assigned cases</span>}
            </li>
          );
        })}
      </ul>
      <div className="manager-trend-legend">
        <span><i style={{ backgroundColor: ACTIVE_COLOR }} aria-hidden="true" /> Active cases</span>
        <span><i style={{ backgroundColor: COMPLETED_COLOR }} aria-hidden="true" /> Completed cases</span>
      </div>
    </>
  );
}

export default function OfficerPerformanceSection({ filters, onOptions, disabled }) {
  const [state, setState] = useState({ status: "loading", data: null, message: "" });
  const [exporting, setExporting] = useState(false);
  const [notice, setNotice] = useState("");
  const { fromDate, toDate, officerId, assignmentStatus } = filters;

  const load = useCallback(async () => {
    setState((current) => ({ ...current, status: "loading", message: "" }));
    try {
      const data = await managerService.officerPerformance({ fromDate, toDate, officerId, assignmentStatus });
      setState({ status: "ready", data, message: "" });
      onOptions?.(data.officerOptions || []);
    } catch (error) {
      setState({ status: "error", data: null, message: error.message || "Could not load officer performance." });
    }
  }, [fromDate, toDate, officerId, assignmentStatus, onOptions]);

  useEffect(() => {
    if (!disabled) load();
  }, [load, disabled]);

  async function handleExport() {
    setExporting(true);
    setNotice("");
    try {
      const blob = await managerService.exportOfficerPerformance({ fromDate, toDate, officerId, assignmentStatus });
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = `officer-performance-${new Date().toISOString().slice(0, 10)}.csv`;
      document.body.appendChild(link);
      link.click();
      link.remove();
      URL.revokeObjectURL(url);
      setNotice("Officer performance CSV exported successfully.");
    } catch (error) {
      setState((current) => ({ ...current, message: error.message || "Could not export officer performance." }));
    } finally {
      setExporting(false);
    }
  }

  if (disabled) return null;
  const { data } = state;
  const officers = data?.officers || [];
  const summary = data?.summary;

  return (
    <section className="manager-subpanel officer-perf" aria-labelledby="officer-perf-title" aria-busy={state.status === "loading"}>
      <div className="officer-perf__head">
        <h2 id="officer-perf-title">Officer-wise Performance</h2>
        <Button type="button" variant="secondary" onClick={handleExport} loading={exporting} loadingText="Exporting…" disabled={state.status !== "ready"}>
          <Download size={16} aria-hidden="true" /> Export Officer CSV
        </Button>
      </div>

      {state.status === "error" && (
        <Alert title="Officer performance error">
          <div className="manager-error-row">
            <span>{state.message}</span>
            <button type="button" className="manager-link-btn" onClick={load}>Try again</button>
          </div>
        </Alert>
      )}
      {state.status === "ready" && state.message && <Alert title="Export error">{state.message}</Alert>}
      {notice && <p className="citizen-notice" role="status">{notice}</p>}
      {state.status === "loading" && !data && <p className="manager-empty" role="status">Loading officer performance…</p>}

      {data && (
        <>
          <p className="officer-perf__summary">
            {summary.officers} officer{summary.officers === 1 ? "" : "s"} · {summary.totalAssigned} assigned ·{" "}
            {summary.activeCases} active · {summary.completedCases} completed · resolution rate {rateText(summary.resolutionRate)}
          </p>

          {officers.length === 0 ? (
            <p className="manager-empty">
              No officers match the selected filters. Officers are added by an Administrator and given grievances in Officer Management.
            </p>
          ) : (
            <div className="manager-table-wrap">
              <table className="manager-table">
                <caption className="sr-only">Officer-wise performance of your department</caption>
                <thead>
                  <tr>
                    <th scope="col">Officer</th>
                    <th scope="col">Total Assigned</th>
                    <th scope="col">Active Cases</th>
                    <th scope="col">Completed Cases</th>
                    <th scope="col">Resolution Rate</th>
                  </tr>
                </thead>
                <tbody>
                  {officers.map((officer) => (
                    <tr key={officer.id}>
                      <td>
                        {officer.name} <small>({officer.officerId}{officer.status === "inactive" ? ", inactive" : ""})</small>
                      </td>
                      <td>{officer.totalAssigned}</td>
                      <td>{officer.activeCases}</td>
                      <td>{officer.completedCases}</td>
                      <td>{rateText(officer.resolutionRate)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          <h3 className="officer-perf__sub">Workload Distribution</h3>
          {officers.length > 0 && <WorkloadChart officers={officers} />}
          <p className="officer-perf__summary">
            Open grievances (Assigned or In Progress) with no officer yet: <strong>{summary.unassignedOpen}</strong>
          </p>

          <details className="officer-perf__defs">
            <summary>How these figures are calculated</summary>
            <dl>
              <div><dt>Total Assigned</dt><dd>{data.definitions.totalAssigned}</dd></div>
              <div><dt>Active Cases</dt><dd>{data.definitions.activeCases}</dd></div>
              <div><dt>Completed Cases</dt><dd>{data.definitions.completedCases}</dd></div>
              <div><dt>Resolution Rate</dt><dd>{data.definitions.resolutionRate}</dd></div>
              <div><dt>Date filter</dt><dd>{data.definitions.dateRange}</dd></div>
              <div><dt>Assignment Status filter</dt><dd>{data.definitions.assignmentStatus}</dd></div>
              <div><dt>Scope</dt><dd>{data.definitions.scope}</dd></div>
            </dl>
          </details>
        </>
      )}
    </section>
  );
}
