import { useRef, useState } from "react";
import { Link, useLocation } from "react-router-dom";
import PortalLayout from "../components/layout/PortalLayout";
import TextField from "../components/ui/TextField";
import CaptchaField, { useCaptcha } from "../components/ui/CaptchaField";
import Button from "../components/ui/Button";
import Alert from "../components/ui/Alert";
import { useCooldown, formatWait } from "../hooks/useCooldown";
import { authService } from "../services/authService";
import { validateEmail } from "../utils/validators";

const BREADCRUMB = [{ label: "Home", to: "/" }, { label: "Forgot Password" }];
const COOLDOWN_SECONDS = 60;

function describeError(error) {
  if (error.code === "TIMEOUT") return "The server took too long to respond. Please try again.";
  if (error.status === 0) return "Could not reach the server. Check your internet connection and try again.";
  if (error.status === 429) return `Too many requests. Please try again in ${formatWait(error.retryAfterSeconds || 900)}.`;
  if (error.status === 400 && error.serverCode === "CAPTCHA_INVALID") return "The CAPTCHA was incorrect or expired. Please try again.";
  if (error.status === 503) return "Password reset email is temporarily unavailable. Please try again later.";
  return "The service is temporarily unavailable. Please try again in a few minutes.";
}

// POST /api/auth/forgot-password. Successful requests use the same answer whether or not the account exists.
export default function ForgotPassword() {
  const location = useLocation();
  // The admin and manager login pages pass their own path so "Back to login" returns to the right place.
  const loginPath = location.state?.loginPath || "/login";
  const staffFlow = loginPath.startsWith("/admin") || loginPath.startsWith("/manager");

  const [email, setEmail] = useState("");
  const [captchaAnswer, setCaptchaAnswer] = useState("");
  const [error, setError] = useState("");
  const [formError, setFormError] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [sentTo, setSentTo] = useState("");
  const { secondsLeft, start } = useCooldown();
  const emailRef = useRef(null);
  const captchaRef = useRef(null);
  const { captcha, loading: captchaLoading, loadError, refresh: refreshCaptcha } = useCaptcha();

  const normalizedEmail = email.trim().toLowerCase();
  // The wait only applies to the address the link was sent to, so a mistyped address can be corrected at once.
  const wait = normalizedEmail === sentTo ? secondsLeft : 0;

  function handleChange(event) {
    setEmail(event.target.value);
    if (formError) setFormError("");
    if (error) setError(validateEmail(event.target.value));
  }

  async function handleSubmit(event) {
    event.preventDefault();
    if (submitting || wait > 0) return;
    setFormError("");

    const problem = validateEmail(email);
    setError(problem);
    if (problem) {
      emailRef.current?.focus();
      return;
    }
    if (!captcha || !captchaAnswer.trim()) {
      setFormError(captcha ? "Enter the characters shown in the CAPTCHA." : "Refresh the CAPTCHA and try again.");
      captchaRef.current?.focus();
      return;
    }

    setSubmitting(true);
    try {
      const request = staffFlow ? authService.forgotStaffPassword : authService.forgotPassword;
      await request({
        email: normalizedEmail,
        captchaId: captcha.id,
        captchaAnswer: captchaAnswer.trim(),
      });
      setSentTo(normalizedEmail);
      start(COOLDOWN_SECONDS);
    } catch (requestError) {
      setFormError(describeError(requestError));
      if (requestError.status === 429) {
        setSentTo(normalizedEmail);
        start(requestError.retryAfterSeconds || 900);
      }
    } finally {
      setCaptchaAnswer("");
      refreshCaptcha();
      setSubmitting(false);
    }
  }

  return (
    <PortalLayout title="Forgot Password" breadcrumb={BREADCRUMB}>
      <section className="card register-success" aria-labelledby="forgot-heading">
        <h1 className="card__title" id="forgot-heading">Forgot Password</h1>
        <p className="card__subtitle">
          Enter your email address. If an account exists, we will email a link to choose a new password.
        </p>

        <form className="login-form" onSubmit={handleSubmit} noValidate>
          {formError && <Alert title="Could not send the link">{formError}</Alert>}

          <TextField
            id="email"
            name="email"
            ref={emailRef}
            label="Email Address"
            required
            type="email"
            inputMode="email"
            autoComplete="email"
            autoCapitalize="none"
            spellCheck={false}
            placeholder="Enter your email address"
            value={email}
            onChange={handleChange}
            readOnly={submitting}
            error={error}
          />

          <fieldset className="panel">
            <legend className="panel__title">Security Verification</legend>
            <CaptchaField
              captcha={captcha}
              loading={captchaLoading}
              loadError={loadError}
              onRefresh={() => {
                setCaptchaAnswer("");
                refreshCaptcha();
              }}
              inputId="captchaAnswer"
              value={captchaAnswer}
              onChange={(event) => {
                setCaptchaAnswer(event.target.value);
                if (formError) setFormError("");
              }}
              error={formError.includes("CAPTCHA") ? formError : ""}
              readOnly={submitting}
              inputRef={captchaRef}
            />
          </fieldset>

          {sentTo && (
            <div className="info-line">
              <p role="status">
                If an account exists for <strong>{sentTo}</strong>, reset instructions will be sent. The link works for 30 minutes.
                If no email arrives shortly, check your spam folder or try again later.
              </p>
            </div>
          )}

          <div className="login-form__actions">
            <Button type="submit" loading={submitting} loadingText="Sending…" disabled={wait > 0}>
              {wait > 0 ? `Send again in ${formatWait(wait)}` : sentTo ? "Send Again" : "Send Reset Link"}
            </Button>
          </div>

          <p className="login-form__register">
            Remembered it? <Link to={loginPath}>Back to login</Link>
          </p>
        </form>
      </section>
    </PortalLayout>
  );
}
