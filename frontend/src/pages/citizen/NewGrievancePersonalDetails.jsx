import { useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { LoaderCircle, MailCheck, ShieldCheck } from "lucide-react";
import Alert from "../../components/ui/Alert";
import Button from "../../components/ui/Button";
import FormErrorSummary from "../../components/ui/FormErrorSummary";
import WizardFrame, { DASHBOARD_PATH } from "../../components/grievance/WizardFrame";
import ConfirmDialog from "../../components/grievance/ConfirmDialog";
import { useAuth } from "../../context/AuthContext";
import { useGrievanceDraft } from "../../hooks/useGrievanceDraft";
import { EMAIL_CHANGE_CHANNEL } from "../../config/auth.config";
import { authService } from "../../services/authService";
import { detectChanges, formatProfileAddress } from "../../utils/personalDetails";
import { validateAddressText, validateEmail, validateFullName } from "../../utils/validators";

export const STEP1_PATH = "/citizen/grievances/new/personal-details";
export const NEXT_STEP_PATH = "/citizen/grievances/new/category";
// How often we check whether the emailed link has been opened: quickly at first, then less and less often.
// Same-browser verification arrives instantly through a BroadcastChannel (see VerifyEmailChange). These slow checks
// only cover the link being opened on another device, and stop when the link itself expires (60 minutes).
const POLL_STEPS_MS = [10000, 20000, 30000, 60000];
const POLL_GIVE_UP_MS = 60 * 60 * 1000;

function describeError(error) {
  if (error.code === "TIMEOUT") return "The server took too long to respond. Please try again.";
  if (error.status === 0) return "Could not reach the server. Check your internet connection and try again.";
  if ([400, 409, 429, 503].includes(error.status)) return error.message;
  return "Something went wrong. Please try again in a few minutes.";
}

// Step 1 of 5: Citizen Personal Details.
// Name, email and address start from the signed-in citizen's profile (GET /api/auth/me) and can be edited.
//  - If anything changed, the citizen must confirm it in a pop-up first.
//  - A changed name is saved to the account (PATCH /api/auth/me). A changed address is used for this grievance only.
//  - A changed email needs the current password, then a verification link is emailed to the NEW address.
//    Nothing is saved or moved forward until that link is opened (this page keeps checking).
export default function NewGrievancePersonalDetails() {
  const navigate = useNavigate();
  const { user, updateProfile, refreshUser } = useAuth();
  const { draft, saveStep, clearDraft } = useGrievanceDraft(user?.id);

  const profileAddressRef = useRef(""); // the profile address the draft address is based on
  const [saved, setSaved] = useState(null); // what is on record: { name, email, address }
  const [form, setForm] = useState({ name: "", email: "", address: "" });
  // The signed-in user already holds the citizen profile (address included) after the app's first /auth/me, so the form
  // can show at once; only a user without it makes the page wait for the request.
  const hasProfileInSession = Boolean(user && user.address !== undefined);
  const [loading, setLoading] = useState(!hasProfileInSession);
  const [loadError, setLoadError] = useState("");
  const [reloadKey, setReloadKey] = useState(0);
  const formRef = useRef(form);
  formRef.current = form; // lets the background refresh see what is typed right now without re-running the effect
  const [errors, setErrors] = useState({});
  const [submitError, setSubmitError] = useState("");

  const [review, setReview] = useState(null); // list of changes while the confirm box is open
  const [password, setPassword] = useState("");
  const [dialogError, setDialogError] = useState("");
  const [busy, setBusy] = useState(false);
  const [pending, setPending] = useState(null); // { email, values, nameChanged } while waiting for the email link
  const [confirmingCancel, setConfirmingCancel] = useState(false);

  const refs = { name: useRef(null), email: useRef(null), address: useRef(null) };
  const finishingRef = useRef(false);
  const finishRef = useRef(null);

  // Fill the form from a profile object (what GET /api/auth/me returns, or the same data kept in the signed-in user).
  function applyProfile(me) {
    // An address confirmed earlier (kept in the draft) survives going to Step 2 and back, but only while the
    // profile address is still the one it was based on. If the profile changed since, the new profile wins.
    const profileAddress = formatProfileAddress(me.address);
    profileAddressRef.current = profileAddress;
    const draftIsCurrent = draft.personalDetails?.profileAddress === profileAddress;
    const address = draftIsCurrent ? draft.personalDetails.address : profileAddress;
    const record = { name: me.name || "", email: me.email || "", address };
    setSaved(record);
    setForm(record);
    if (draft.emailVerification) setPending(draft.emailVerification);
    return record;
  }

  useEffect(() => {
    const controller = new AbortController();
    setLoadError("");
    // The signed-in user (loaded when the app started) already holds the full citizen profile, so show the form at
    // once and check with the server in the background. Only when it is missing do we wait for the request.
    const seeded = Boolean(user && user.address !== undefined);
    const seedRecord = seeded ? applyProfile(user) : null;
    setLoading(!seeded);
    authService
      .me({ signal: controller.signal })
      .then(({ user: me }) => {
        if (controller.signal.aborted) return;
        if (!seeded) { applyProfile(me); return; }
        // Background check: use the server's version only if the person has not started typing yet.
        const typed = formRef.current;
        const untouched = typed.name === seedRecord.name && typed.email === seedRecord.email && typed.address === seedRecord.address;
        if (untouched) applyProfile(me);
      })
      .catch((error) => {
        if (controller.signal.aborted || seeded) return; // the form is already usable; a failed refresh can wait
        setLoadError(error.message || "Your profile could not be loaded.");
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
    // The draft and the signed-in user are read once per load on purpose; typing must not trigger another request.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [reloadKey]);

  // Saves everything and moves to Step 2. Used when nothing needs verifying, or after the email is verified.
  async function finish(values, { nameChanged, emailChanged }) {
    if (nameChanged) await updateProfile({ name: values.name }); // also refreshes the signed-in user
    else if (emailChanged) await refreshUser();
    saveStep("personalDetails", { fullName: values.name, email: values.email, address: values.address, profileAddress: profileAddressRef.current });
    saveStep("emailVerification", null);
    navigate(NEXT_STEP_PATH);
  }
  finishRef.current = finish;

  // While we wait for the email link: ask the server every few seconds whether the email has changed.
  useEffect(() => {
    if (!pending) return undefined;
    let stopped = false;
    async function check() {
      if (finishingRef.current) return;
      try {
        const { user: me } = await authService.me();
        if (stopped || (me.email || "").toLowerCase() !== pending.email) return;
        finishingRef.current = true;
        try {
          await finishRef.current(pending.values, { nameChanged: pending.nameChanged, emailChanged: true });
        } catch (error) {
          // The email IS verified now, but the name could not be saved. Go back to the form to try again.
          finishingRef.current = false;
          setPending(null);
          setSaved((current) => ({ ...current, email: pending.email }));
          setForm((current) => ({ ...current, email: pending.email }));
          setSubmitError(`Your email was verified, but your details could not be saved: ${describeError(error)}`);
        }
      } catch {
        // A network hiccup: the next check will try again.
      }
    }
    const startedAt = Date.now();
    let attempt = 0;
    let timer;
    const schedule = () => {
      timer = setTimeout(async () => {
        // A hidden tab does not poll; coming back to it checks straight away (see onVisible).
        if (document.visibilityState === "visible") await check();
        attempt += 1;
        // The emailed link only works for 60 minutes, so checking after that is pointless.
        if (!stopped && Date.now() - startedAt < POLL_GIVE_UP_MS) schedule();
      }, POLL_STEPS_MS[Math.min(attempt, POLL_STEPS_MS.length - 1)]);
    };
    schedule();
    // Coming back after signing in again (see VerifyEmailChange): the new address is already the account's, so
    // there is no need to wait for the first timer.
    check();
    const onVisible = () => { if (document.visibilityState === "visible") check(); };
    document.addEventListener("visibilitychange", onVisible);
    // The verification page (another tab of this browser) announces success: check immediately.
    let channel = null;
    try {
      channel = new BroadcastChannel(EMAIL_CHANGE_CHANNEL);
      channel.onmessage = () => { check(); };
    } catch { /* no BroadcastChannel: the slow checks above still work */ }
    return () => {
      stopped = true;
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", onVisible);
      channel?.close();
    };
  }, [pending]);

  function change(event) {
    const { name, value } = event.target;
    setForm((current) => ({ ...current, [name]: value }));
    setErrors((current) => ({ ...current, [name]: "" }));
    if (submitError) setSubmitError("");
  }

  function validate() {
    const found = {
      name: validateFullName(form.name) || (form.name.trim().length > 120 ? "Full name must be 120 characters or fewer." : ""),
      email: validateEmail(form.email),
      address: validateAddressText(form.address),
    };
    return Object.fromEntries(Object.entries(found).filter(([, message]) => message));
  }

  function currentValues() {
    return { name: form.name.trim().replace(/\s+/g, " "), email: form.email.trim().toLowerCase(), address: form.address.trim() };
  }

  function handleSubmit(event) {
    event.preventDefault();
    if (!saved || pending) return;
    setSubmitError("");
    const found = validate();
    setErrors(found);
    const firstInvalid = ["name", "email", "address"].find((field) => found[field]);
    if (firstInvalid) {
      refs[firstInvalid].current?.focus();
      return;
    }
    const changes = detectChanges(saved, form);
    if (!changes.length) {
      finish(currentValues(), { nameChanged: false, emailChanged: false }).catch((error) => setSubmitError(describeError(error)));
      return;
    }
    setPassword("");
    setDialogError("");
    setReview(changes); // opens the confirmation box
  }

  async function confirmChanges() {
    const values = currentValues();
    const emailChange = review.find((item) => item.field === "email");
    const nameChanged = review.some((item) => item.field === "name");
    if (emailChange && !password) {
      setDialogError("Enter your current password to change your email address.");
      return;
    }
    setBusy(true);
    setDialogError("");
    try {
      if (emailChange) {
        await authService.requestEmailChange({ email: values.email, currentPassword: password });
        finishingRef.current = false;
        setPending({ email: values.email, values, nameChanged });
        saveStep("emailVerification", { email: values.email, values, nameChanged });
        setReview(null);
        setPassword("");
      } else {
        await finish(values, { nameChanged, emailChanged: false });
      }
    } catch (error) {
      setDialogError(describeError(error));
    } finally {
      setBusy(false);
    }
  }

  function confirmCancel() {
    clearDraft();
    navigate(DASHBOARD_PATH);
  }

  const emailChange = review?.find((item) => item.field === "email");
  const locked = Boolean(pending); // fields are frozen while we wait for the email link
  const invalid = (field) => (errors[field] ? "true" : undefined);
  const fieldError = (field) => errors[field] && <p className="gw-error" id={`gw-${field}-error`} role="alert">{errors[field]}</p>;

  return (
    <WizardFrame currentStep={1}>
      <div className="gw-card">
        <form className="gw-form" onSubmit={handleSubmit} noValidate aria-labelledby="gw-form-title">
          <h2 id="gw-form-title">Citizen Personal Information</h2>
          <FormErrorSummary errors={errors} />

          {loading && <p className="gw-status" role="status">Loading your details…</p>}

          {loadError && (
            <div className="gw-load-error">
              <Alert title="Could not load your details">{loadError}</Alert>
              <Button type="button" variant="secondary" onClick={() => setReloadKey((key) => key + 1)}>Try again</Button>
            </div>
          )}

          {submitError && <Alert title="Your details were not saved">{submitError}</Alert>}

          {saved && !loading && (
            <>
              <div className="gw-grid">
                <div className="gw-field">
                  <label htmlFor="gw-name">Full Name <b aria-hidden="true">*</b></label>
                  <input id="gw-name" name="name" ref={refs.name} value={form.name} onChange={change} disabled={locked}
                    autoComplete="name" maxLength={120} aria-required="true"
                    aria-invalid={invalid("name")} aria-describedby={errors.name ? "gw-name-error" : undefined} />
                  {fieldError("name")}
                </div>


                <div className="gw-field">
                  <label htmlFor="gw-email">Email Address <b aria-hidden="true">*</b></label>
                  <input id="gw-email" name="email" type="email" ref={refs.email} value={form.email} onChange={change} disabled={locked}
                    autoComplete="email" maxLength={254} aria-required="true"
                    aria-invalid={invalid("email")} aria-describedby={errors.email ? "gw-email-error" : "gw-email-note"} />
                  {fieldError("email") || <p className="gw-note" id="gw-email-note">Changing your email needs verification.</p>}
                </div>

                <div className="gw-field gw-field--wide">
                  <label htmlFor="gw-address">Residential Address</label>
                  <textarea id="gw-address" name="address" ref={refs.address} rows={4} maxLength={500} value={form.address}
                    onChange={change} disabled={locked}
                    aria-invalid={invalid("address")} aria-describedby={errors.address ? "gw-address-error" : "gw-address-note"} />
                  {fieldError("address") || (
                    <p className="gw-note" id="gw-address-note">Changes here apply to this grievance only. Update your profile to change the saved address.</p>
                  )}
                </div>
              </div>

              {pending ? (
                <>
                  <div className="gw-pending" role="status">
                    <MailCheck size={22} aria-hidden="true" />
                    <div>
                      <p className="gw-pending__title">Verify your new email address</p>
                      <p>
                        We sent a verification link to <strong>{pending.email}</strong>. Open it to confirm your email.
                        This page continues by itself once it is verified, and your details are saved only after that.
                      </p>
                      <p className="gw-note">
                        For your security, changing the email signs you out on every device. If that happens, sign in again
                        with <strong>{pending.email}</strong>: the answers you typed are kept and you continue from here
                        (files you picked will need to be added again).
                      </p>
                      <p className="gw-note">
                        <LoaderCircle className="gw-spin" size={14} aria-hidden="true" /> Waiting for verification… The link expires in 60 minutes.
                        If you cannot find it, check your spam folder.
                      </p>
                    </div>
                  </div>
                  <div className="gw-actions">
                    <Button type="button" variant="secondary" onClick={() => { setPending(null); saveStep("emailVerification", null); }}>Back to edit</Button>
                    <Button type="button" variant="secondary" onClick={() => setConfirmingCancel(true)}>Cancel</Button>
                  </div>
                </>
              ) : (
                <div className="gw-actions">
                  <Button type="submit">Save &amp; Proceed</Button>
                  <Button type="button" variant="secondary" onClick={() => setConfirmingCancel(true)}>Cancel</Button>
                </div>
              )}
            </>
          )}

          {/* If the profile could not load there is nothing to proceed with, but leaving must still work. */}
          {loadError && (
            <div className="gw-actions">
              <Button type="button" variant="secondary" onClick={() => setConfirmingCancel(true)}>Cancel</Button>
            </div>
          )}
        </form>

        <aside className="gw-aside" aria-label="Information">
          <div className="gw-aside__note">
            <ShieldCheck size={20} aria-hidden="true" />
            <p>Please verify your contact information before proceeding.</p>
          </div>
        </aside>
      </div>

      <ConfirmDialog
        open={Boolean(review)}
        title="Confirm your changes"
        message="You have changed the following details:"
        error={dialogError}
        busy={busy}
        confirmLabel={emailChange ? "Send verification link" : "Confirm & Save"}
        busyLabel={emailChange ? "Sending link…" : "Saving…"}
        cancelLabel="Go back"
        onConfirm={confirmChanges}
        onCancel={() => setReview(null)}
      >
        <ul className="gw-changes">
          {(review || []).map((item) => (
            <li key={item.field}>
              <strong>{item.label}</strong>
              <span className="gw-changes__from">{item.from || "(empty)"}</span>
              <span className="gw-changes__to">{item.to || "(empty)"}</span>
            </li>
          ))}
        </ul>
        <p className="gw-note">Your name and email are updated on your account. The address is used for this grievance only.</p>
        {emailChange && (
          <>
            <p>
              A verification link will be sent to <strong>{emailChange.to}</strong>. Your progress is saved only after you verify it.
            </p>
            <div className="gw-field">
              <label htmlFor="gw-password">Current password <b aria-hidden="true">*</b></label>
              <input id="gw-password" type="password" autoComplete="current-password" value={password}
                onChange={(event) => { setPassword(event.target.value); setDialogError(""); }} disabled={busy} />
            </div>
          </>
        )}
      </ConfirmDialog>

      <ConfirmDialog
        open={confirmingCancel}
        title="Cancel this grievance?"
        message="The information you entered will be discarded and you will return to your dashboard."
        confirmLabel="Yes, cancel"
        cancelLabel="No, continue"
        onConfirm={confirmCancel}
        onCancel={() => setConfirmingCancel(false)}
      />
    </WizardFrame>
  );
}
