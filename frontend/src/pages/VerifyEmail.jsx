import { useState } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import PortalLayout from "../components/layout/PortalLayout";
import TextField from "../components/ui/TextField";
import Button from "../components/ui/Button";
import Alert from "../components/ui/Alert";
import { CITIZEN_HOME_PATH } from "../config/auth.config";
import { useAuth } from "../context/AuthContext";
import { formatWait } from "../hooks/useCooldown";
import { useResendCode } from "../hooks/useResendCode";
import { clearPendingRegistration, getPendingRegistration } from "../utils/pendingRegistration";

const BREADCRUMB = [{ label: "Home", to: "/" }, { label: "Verify Email" }];
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

// Email verification by six-digit code. Registration details stay in router memory and are sent only after code entry.
export default function VerifyEmail() {
  const location = useLocation();
  const navigate = useNavigate();
  const { verifyEmail } = useAuth();
  const [email, setEmail] = useState(location.state?.email || "");
  const [code, setCode] = useState("");
  const [formError, setFormError] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const resend = useResendCode();

  async function handleSubmit(event) {
    event.preventDefault();
    if (submitting) return;
    setFormError("");
    const normalizedEmail = email.trim().toLowerCase();
    if (!EMAIL_PATTERN.test(normalizedEmail)) {
      setFormError("Enter a valid email address.");
      return;
    }
    if (!/^\d{6}$/.test(code)) {
      setFormError("Enter the six-digit code from your email.");
      return;
    }

    setSubmitting(true);
    try {
      const registration = getPendingRegistration(normalizedEmail);
      const result = await verifyEmail({
        ...registration,
        email: normalizedEmail,
        code,
      });
      clearPendingRegistration(normalizedEmail);
      // A verified citizen is signed in straight away.
      navigate(result.token ? CITIZEN_HOME_PATH : "/login", { replace: true });
    } catch (error) {
      setFormError(error.status === 0
        ? "Could not reach the server. Check your connection and try again."
        : error.status === 400
          ? "That email code is invalid, expired, or has reached its attempt limit. Request a new code and try again."
          : error.status === 409
            ? "An account with this email already exists. Sign in instead."
            : "Email verification is temporarily unavailable. Please try again.");
      setSubmitting(false);
    }
  }

  async function handleResend() {
    const normalizedEmail = email.trim().toLowerCase();
    if (!EMAIL_PATTERN.test(normalizedEmail)) {
      setFormError("Enter the email address you used to register.");
      return;
    }
    setFormError("");
    await resend.send(normalizedEmail);
  }

  const resendWait = resend.secondsLeftFor(email);

  return (
    <PortalLayout title="Verify Email" breadcrumb={BREADCRUMB}>
      <section className="card register-success" aria-labelledby="verify-heading" aria-live="polite">
        <h1 className="card__title" id="verify-heading">Verify Your Email</h1>
        <p className="card__subtitle">
          Enter the six-digit code sent to your email. Your account is created only after verification.
        </p>
        {!getPendingRegistration(email.trim().toLowerCase()) && (
          <p className="register-note">
            If you are completing a new registration, restart it in this tab so your profile and password can be
            submitted with the code. <Link className="link" to="/register" state={{ email }}>Restart registration</Link>.
          </p>
        )}
        {formError && <Alert title="Verification failed">{formError}</Alert>}
        <form className="login-form" onSubmit={handleSubmit} noValidate>
          <TextField
            id="verification-email"
            label="Email address"
            type="email"
            autoComplete="email"
            required
            value={email}
            onChange={(event) => {
              setEmail(event.target.value);
              resend.reset();
            }}
            readOnly={submitting}
          />
          <TextField
            id="verification-code"
            label="Email verification code"
            type="text"
            inputMode="numeric"
            autoComplete="one-time-code"
            maxLength={6}
            required
            value={code}
            onChange={(event) => setCode(event.target.value.replace(/\D/g, "").slice(0, 6))}
            readOnly={submitting}
          />
          <div className="login-form__actions">
            <Button type="submit" loading={submitting} loadingText="Verifying…">Verify Email</Button>
            <Button
              type="button"
              variant="secondary"
              loading={resend.sending}
              loadingText="Sending…"
              disabled={resendWait > 0}
              onClick={handleResend}
            >
              {resendWait > 0 ? `Resend in ${formatWait(resendWait)}` : "Resend Email Code"}
            </Button>
          </div>
          {resend.message && (
            <p role={resend.state === "sent" ? "status" : "alert"}>{resend.message}</p>
          )}
        </form>
      </section>
    </PortalLayout>
  );
}
