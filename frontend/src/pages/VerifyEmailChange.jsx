import { useEffect, useRef, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { CircleCheck, LoaderCircle } from "lucide-react";
import PortalLayout from "../components/layout/PortalLayout";
import Alert from "../components/ui/Alert";
import { useAuth } from "../context/AuthContext";
import { authService } from "../services/authService";

const BREADCRUMB = [{ label: "Home", to: "/" }, { label: "Verify Email Address" }];
const FORM_PATH = "/citizen/grievances/new/personal-details";

// The page the link in the "Confirm your new email address" email opens.
// POST /api/auth/verify-email-change/:token (the link works once, for 60 minutes).
export default function VerifyEmailChange() {
  const { token } = useParams();
  const { status, refreshUser } = useAuth();
  const [state, setState] = useState({ phase: "working", message: "" });
  const started = useRef(false); // the link is single-use: make sure we only call the server once

  useEffect(() => {
    if (started.current) return;
    started.current = true;
    authService
      .verifyEmailChange(token)
      .then(() => {
        setState({ phase: "done", message: "" });
        // If this browser is signed in, update the name/email shown around the portal.
        if (status === "authenticated") refreshUser().catch(() => {});
      })
      .catch((error) => setState({
        phase: "failed",
        message: error.status === 0
          ? "Could not reach the server. Check your internet connection and open the link again."
          : error.message || "This verification link is invalid or has expired.",
      }));
    // Runs once per visit on purpose.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const continuePath = status === "authenticated" ? FORM_PATH : "/login";

  return (
    <PortalLayout title="Verify Email Address" breadcrumb={BREADCRUMB}>
      <section className="card" aria-labelledby="verify-change-heading">
        <h1 className="card__title" id="verify-change-heading">Verify Email Address</h1>
        {state.phase === "working" && (
          <p role="status"><LoaderCircle className="gw-spin" size={16} aria-hidden="true" /> Verifying your new email address…</p>
        )}
        {state.phase === "done" && (
          <>
            <p className="gw-verified" role="status"><CircleCheck size={20} aria-hidden="true" /> Your email address has been verified and updated.</p>
            <p>
              If your grievance form is still open in another tab, it will continue automatically. You can also{" "}
              <Link className="link" to={continuePath}>{status === "authenticated" ? "go back to the grievance form" : "sign in again"}</Link>.
            </p>
          </>
        )}
        {state.phase === "failed" && (
          <>
            <Alert title="Could not verify your email">{state.message}</Alert>
            <p><Link className="link" to={continuePath}>{status === "authenticated" ? "Back to the grievance form" : "Go to sign in"}</Link></p>
          </>
        )}
      </section>
    </PortalLayout>
  );
}
