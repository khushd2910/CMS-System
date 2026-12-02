import { useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { Lock, ShieldCheck } from "lucide-react";
import Alert from "../../components/ui/Alert";
import Button from "../../components/ui/Button";
import PortalLayout from "../../components/layout/PortalLayout";
import GrievanceStepper from "../../components/grievance/GrievanceStepper";
import ConfirmDialog from "../../components/grievance/ConfirmDialog";
import { useAuth } from "../../context/AuthContext";
import { useGrievanceDraft } from "../../hooks/useGrievanceDraft";
import { authService } from "../../services/authService";
import { formatProfileAddress } from "../../utils/personalDetails";
import {
  normalizeIndianMobile,
  validateAddressText,
  validateEmail,
  validateFullName,
  validateIndianMobile,
} from "../../utils/validators";

export const NEXT_STEP_PATH = "/citizen/grievances/new/category";
const CANCEL_PATH = "/citizen/dashboard";

// Step 1 of 5: Citizen Personal Details.
// Name, email and mobile come from the signed-in citizen's profile (GET /api/auth/me) and are read-only.
// The address starts from the profile but can be corrected for this grievance only.
export default function NewGrievancePersonalDetails() {
  const navigate = useNavigate();
  const { user } = useAuth();
  const { draft, saveStep, clearDraft } = useGrievanceDraft(user?.id);

  const [profile, setProfile] = useState(null); // { name, email, mobile }
  const [address, setAddress] = useState("");
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
  const [errors, setErrors] = useState({});
  const [confirmingCancel, setConfirmingCancel] = useState(false);
  const [reloadKey, setReloadKey] = useState(0);
  const addressRef = useRef(null);

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setLoadError("");
    authService
      .me({ signal: controller.signal })
      .then(({ user: me }) => {
        setProfile({
          name: me.name || "",
          email: me.email || "",
          // The backend does not store citizen mobile numbers (see backend/CHANGES.md), so this is
          // normally empty. If the API ever returns one, it is shown here automatically.
          mobile: normalizeIndianMobile(me.mobileNo ?? me.contactNumber ?? ""),
        });
        // A saved draft wins over the profile, so edits survive going to Step 2 and back.
        const saved = draft.personalDetails?.address;
        setAddress(saved !== undefined ? saved : formatProfileAddress(me.address));
      })
      .catch((error) => {
        if (controller.signal.aborted) return;
        setLoadError(error.message || "Your profile could not be loaded.");
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
    // The draft is read once per load on purpose; typing must not trigger another request.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [reloadKey]);

  function handleSubmit(event) {
    event.preventDefault();
    if (!profile) return;
    const found = {
      fullName: validateFullName(profile.name),
      email: validateEmail(profile.email),
      mobile: validateIndianMobile(profile.mobile),
      address: validateAddressText(address),
    };
    const clean = Object.fromEntries(Object.entries(found).filter(([, message]) => message));
    setErrors(clean);
    if (Object.keys(clean).length) {
      if (clean.address) addressRef.current?.focus();
      return;
    }
    saveStep("personalDetails", {
      fullName: profile.name.trim(),
      email: profile.email.trim(),
      mobile: profile.mobile,
      address: address.trim(),
    });
    navigate(NEXT_STEP_PATH);
  }

  function confirmCancel() {
    clearDraft();
    navigate(CANCEL_PATH);
  }

  return (
    <PortalLayout title="Submit New Grievance" breadcrumb={[
      { label: "Home", to: CANCEL_PATH },
      { label: "Citizen Dashboard", to: CANCEL_PATH },
      { label: "Submit New Grievance" },
    ]}>
      <section className="gw-page" aria-labelledby="gw-title">
        <header className="gw-intro">
          <h1 id="gw-title">Submit New Grievance</h1>
          <p>
            Please provide accurate information about your grievance. Your complaint will be forwarded to the
            appropriate government department for review and resolution.
          </p>
        </header>

        <p className="gw-security">
          <Lock size={18} aria-hidden="true" />
          Your submitted information will be handled securely and used for grievance redressal purposes.
        </p>

        <GrievanceStepper currentStep={1} />

        <div className="gw-card">
          <form className="gw-form" onSubmit={handleSubmit} noValidate aria-labelledby="gw-form-title">
            <h2 id="gw-form-title">Citizen Personal Information</h2>

            {loading && <p className="gw-status" role="status">Loading your details…</p>}

            {loadError && (
              <div className="gw-load-error">
                <Alert title="Could not load your details">{loadError}</Alert>
                <Button type="button" variant="secondary" onClick={() => setReloadKey((key) => key + 1)}>
                  Try again
                </Button>
              </div>
            )}

            {profile && !loading && (
              <>
                <div className="gw-grid">
                  <div className="gw-field">
                    <label htmlFor="gw-name">Full Name <b aria-hidden="true">*</b></label>
                    <input id="gw-name" value={profile.name} readOnly aria-required="true"
                      aria-invalid={errors.fullName ? "true" : undefined}
                      aria-describedby={errors.fullName ? "gw-name-error" : undefined} />
                    {errors.fullName && <p className="gw-error" id="gw-name-error" role="alert">{errors.fullName}</p>}
                  </div>

                  <div className="gw-field">
                    <label htmlFor="gw-mobile">Registered Mobile Number <b aria-hidden="true">*</b></label>
                    <div className="gw-mobile">
                      <span className="gw-mobile__code" aria-hidden="true">+91</span>
                      <input id="gw-mobile" value={profile.mobile} readOnly inputMode="tel" autoComplete="tel-national"
                        placeholder="Not available in your profile"
                        aria-invalid={errors.mobile ? "true" : undefined}
                        aria-describedby={errors.mobile ? "gw-mobile-error" : undefined} />
                    </div>
                    {errors.mobile && <p className="gw-error" id="gw-mobile-error" role="alert">{errors.mobile}</p>}
                  </div>

                  <div className="gw-field">
                    <label htmlFor="gw-email">Email Address <b aria-hidden="true">*</b></label>
                    <input id="gw-email" type="email" value={profile.email} readOnly aria-required="true"
                      aria-invalid={errors.email ? "true" : undefined}
                      aria-describedby={errors.email ? "gw-email-error" : undefined} />
                    {errors.email && <p className="gw-error" id="gw-email-error" role="alert">{errors.email}</p>}
                  </div>

                  <div className="gw-field gw-field--wide">
                    <label htmlFor="gw-address">Residential Address</label>
                    <textarea id="gw-address" ref={addressRef} rows={4} maxLength={500} value={address}
                      onChange={(event) => { setAddress(event.target.value); setErrors((current) => ({ ...current, address: "" })); }}
                      aria-invalid={errors.address ? "true" : undefined}
                      aria-describedby={errors.address ? "gw-address-error" : "gw-address-note"} />
                    {errors.address
                      ? <p className="gw-error" id="gw-address-error" role="alert">{errors.address}</p>
                      : <p className="gw-note" id="gw-address-note">Changes here apply to this grievance only. Update your profile to change the saved address.</p>}
                  </div>
                </div>

                <div className="gw-actions">
                  <Button type="submit">Save &amp; Proceed</Button>
                  <Button type="button" variant="secondary" onClick={() => setConfirmingCancel(true)}>Cancel</Button>
                </div>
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
      </section>

      <ConfirmDialog
        open={confirmingCancel}
        title="Cancel this grievance?"
        message="The information you entered will be discarded and you will return to your dashboard."
        confirmLabel="Yes, cancel"
        cancelLabel="No, continue"
        onConfirm={confirmCancel}
        onCancel={() => setConfirmingCancel(false)}
      />
    </PortalLayout>
  );
}
