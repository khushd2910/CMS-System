import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import Alert from "../../components/ui/Alert";
import Button from "../../components/ui/Button";
import ConfirmDialog from "../../components/grievance/ConfirmDialog";
import PortalLayout from "../../components/layout/PortalLayout";
import { useAuth } from "../../context/AuthContext";
import { yearsAgoIST } from "../../utils/dateTime";
import { authService } from "../../services/authService";
import { JURISDICTION_STATE } from "../../config/locationDetails";
import { LOCATIONS } from "../../data/locations";
import { MIN_CITIZEN_AGE_YEARS, validateDob, validateEmail, validateNewPassword, validatePin } from "../../utils/validators";

const EMPTY_ADDRESS = {
  state: JURISDICTION_STATE,
  district: "",
  cityOrTaluka: "",
  villageOrWard: "",
  line: "",
  landmark: "",
  pinCode: "",
};
const GENDERS = [
  { value: "male", text: "Male" },
  { value: "female", text: "Female" },
  { value: "other", text: "Other" },
  { value: "prefer_not_to_say", text: "Prefer not to say" },
];
const LATEST_DOB = yearsAgoIST(MIN_CITIZEN_AGE_YEARS);
const DISTRICTS = LOCATIONS[JURISDICTION_STATE] || {};

// Update Profile.
// Three separate forms, because they are saved by different requests and have different safety rules:
//   1. Personal details (name, date of birth, gender, address)  -> PATCH /api/auth/me
//   2. Email address (needs the current password; a link is sent to the NEW address) -> POST /api/auth/me/email-change
//   3. Password (needs the current password; other devices are signed out)           -> POST /api/auth/me/change-password
// The portal serves Gujarat only, so State is fixed and District / Taluka are lists (the server rejects other values).
export default function CitizenProfile() {
  const { user, updateProfile, changePassword, logout } = useAuth();
  const [name, setName] = useState(user?.name || "");
  const [dob, setDob] = useState("");
  const [gender, setGender] = useState("");
  const [address, setAddress] = useState(EMPTY_ADDRESS);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [profileError, setProfileError] = useState("");
  const [profileNotice, setProfileNotice] = useState("");
  const [loadError, setLoadError] = useState("");

  const [emailForm, setEmailForm] = useState({ email: "", currentPassword: "" });
  const [emailBusy, setEmailBusy] = useState(false);
  const [emailError, setEmailError] = useState("");
  const [emailNotice, setEmailNotice] = useState("");

  const [passwordForm, setPasswordForm] = useState({ currentPassword: "", newPassword: "", confirm: "" });
  const [passwordBusy, setPasswordBusy] = useState(false);
  const [passwordError, setPasswordError] = useState("");
  const [passwordNotice, setPasswordNotice] = useState("");
  const [deleteForm, setDeleteForm] = useState({ password: "", confirm: "" });
  const [deleteBusy, setDeleteBusy] = useState(false);
  const [deleteError, setDeleteError] = useState("");
  const [deleteConfirmOpen, setDeleteConfirmOpen] = useState(false); // the "are you sure?" box (replaces window.confirm)

  useEffect(() => {
    let active = true;
    authService.me()
      .then(({ user: profile }) => {
        if (!active) return;
        setName(profile.name || "");
        setDob(profile.dateOfBirth || "");
        setGender(profile.gender || "");
        setAddress({ ...EMPTY_ADDRESS, ...(profile.address || {}), state: JURISDICTION_STATE === profile.address?.state ? profile.address.state : "" });
      })
      .catch((error) => {
        if (active) setLoadError(error.message || "Could not load your profile.");
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => { active = false; };
  }, []);

  const districts = useMemo(() => Object.keys(DISTRICTS), []);
  const talukas = DISTRICTS[address.district] || [];

  // An older account may hold a value that is not on the official list (for example a misspelling).
  // The lists cannot show it, so say so instead of leaving a blank box with no explanation.
  const needsLocationReselect = !loading && !loadError && (!address.state || !DISTRICTS[address.district] || !talukas.includes(address.cityOrTaluka));

  function touchProfile() {
    setProfileError("");
    setProfileNotice("");
  }

  function updateAddress(event) {
    const { name: field, value } = event.target;
    touchProfile();
    setAddress((current) => {
      const next = { ...current, [field]: field === "pinCode" ? value.replace(/\D/g, "").slice(0, 6) : value };
      // A new district makes the old taluka invalid. Only the taluka is reset: typed text is never wiped.
      if (field === "district") next.cityOrTaluka = "";
      return next;
    });
  }

  async function handleProfileSubmit(event) {
    event.preventDefault();
    if (saving) return;
    if (name.trim().length < 2) return setProfileError("Name must be at least 2 characters.");
    const dobError = validateDob(dob);
    if (dobError) return setProfileError(dobError);
    if (address.state !== JURISDICTION_STATE) return setProfileError(`Select ${JURISDICTION_STATE} as the state.`);
    if (!DISTRICTS[address.district]) return setProfileError("Select your district from the list.");
    if (!talukas.includes(address.cityOrTaluka)) return setProfileError("Select your city or taluka from the list.");
    if (!address.line.trim()) return setProfileError("Enter your address line.");
    const pinError = validatePin(address.pinCode);
    if (pinError) return setProfileError(pinError);

    setSaving(true);
    setProfileError("");
    setProfileNotice("");
    try {
      // An empty date or gender is sent as "" so the server clears it.
      await updateProfile({ name: name.trim(), dateOfBirth: dob || "", gender: gender || "", address });
      setProfileNotice("Your profile has been updated.");
    } catch (error) {
      setProfileError(error.message || "Could not update your profile.");
    } finally {
      setSaving(false);
    }
  }

  async function handleEmailSubmit(event) {
    event.preventDefault();
    if (emailBusy) return;
    const email = emailForm.email.trim().toLowerCase();
    const problem = validateEmail(email);
    if (problem) return setEmailError(problem);
    if (email === String(user?.email || "").toLowerCase()) return setEmailError("That is already your email address.");
    if (!emailForm.currentPassword) return setEmailError("Enter your current password to change your email address.");

    setEmailBusy(true);
    setEmailError("");
    setEmailNotice("");
    try {
      await authService.requestEmailChange({ email, currentPassword: emailForm.currentPassword });
      setEmailNotice(`We sent a verification link to ${email}. Your email address changes only after you open that link (it works for 60 minutes). Until then you keep signing in with ${user?.email}.`);
      setEmailForm({ email: "", currentPassword: "" });
    } catch (error) {
      setEmailError(error.status === 0 ? "Could not reach the server. Check your internet connection and try again." : error.message || "Could not start the email change.");
    } finally {
      setEmailBusy(false);
    }
  }

  // Step 1: check the form, then ask "are you sure?" in the app's own dialog.
  function handleDeleteSubmit(event) {
    event.preventDefault();
    if (deleteBusy) return;
    if (!deleteForm.password) return setDeleteError("Enter your password.");
    if (deleteForm.confirm !== "DELETE") return setDeleteError("Type DELETE to confirm.");
    setDeleteError("");
    return setDeleteConfirmOpen(true);
  }

  // Step 2: runs only when the person presses the dialog's confirm button.
  async function handleDeleteConfirmed() {
    if (deleteBusy) return;
    setDeleteBusy(true);
    setDeleteError("");
    try {
      await authService.deleteAccount(deleteForm);
      await logout();
    } catch (error) {
      setDeleteConfirmOpen(false);
      setDeleteError(error.message || "The account could not be deleted.");
      setDeleteBusy(false);
    }
  }

  async function handlePasswordSubmit(event) {
    event.preventDefault();
    if (passwordBusy) return;
    const { currentPassword, newPassword, confirm } = passwordForm;
    if (!currentPassword) return setPasswordError("Enter your current password.");
    const policyError = validateNewPassword(newPassword);
    if (policyError) return setPasswordError(policyError);
    if (newPassword === currentPassword) return setPasswordError("Choose a new password that is different from your current one.");
    if (newPassword !== confirm) return setPasswordError("The new passwords do not match.");

    setPasswordBusy(true);
    setPasswordError("");
    setPasswordNotice("");
    try {
      await changePassword({ currentPassword, newPassword });
      setPasswordNotice("Your password has been changed. You were signed out of your other devices.");
      setPasswordForm({ currentPassword: "", newPassword: "", confirm: "" });
    } catch (error) {
      setPasswordError(error.status === 0 ? "Could not reach the server. Check your internet connection and try again." : error.message || "Could not change your password.");
    } finally {
      setPasswordBusy(false);
    }
  }

  const setEmailField = (field) => (event) => { setEmailForm((current) => ({ ...current, [field]: event.target.value })); setEmailError(""); setEmailNotice(""); };
  const setPasswordField = (field) => (event) => { setPasswordForm((current) => ({ ...current, [field]: event.target.value })); setPasswordError(""); setPasswordNotice(""); };

  return (
    <PortalLayout title="Update Profile">
      <section className="citizen-page citizen-profile" aria-labelledby="citizen-profile-title">
        <header className="citizen-page__header">
          <div>
            <p className="citizen-eyebrow">Your account</p>
            <h1 id="citizen-profile-title">Update Profile</h1>
            <p>Keep your details, email address and password up to date.</p>
          </div>
        </header>
        {loadError && <Alert title="Profile unavailable">{loadError}</Alert>}
        {loading ? (
          <p className="citizen-empty" role="status">Loading your profile…</p>
        ) : !loadError && (
          <>
            <form className="citizen-form" onSubmit={handleProfileSubmit} aria-labelledby="profile-details-title">
              <h2 id="profile-details-title" className="citizen-profile__heading">Personal details</h2>
              {profileError && <Alert title="Profile">{profileError}</Alert>}
              {profileNotice && <p className="citizen-notice" role="status">{profileNotice}</p>}
              <label>
                <span>Full name <b aria-hidden="true">*</b></span>
                <input value={name} onChange={(event) => { setName(event.target.value); touchProfile(); }} minLength={2} maxLength={120} required />
              </label>
              <label>
                <span>Date of birth <small>(optional, {MIN_CITIZEN_AGE_YEARS} or older)</small></span>
                <input type="date" value={dob} max={LATEST_DOB} min="1900-01-01" autoComplete="bday" onChange={(event) => { setDob(event.target.value); touchProfile(); }} />
              </label>
              <label>
                <span>Gender <small>(optional)</small></span>
                <select value={gender} onChange={(event) => { setGender(event.target.value); touchProfile(); }}>
                  <option value="">Not specified</option>
                  {GENDERS.map(({ value, text }) => <option key={value} value={value}>{text}</option>)}
                </select>
              </label>
              <fieldset className="citizen-form__fieldset">
                <legend>Address</legend>
                {needsLocationReselect && (
                  <p className="citizen-profile__hint" role="note">
                    Choose your district and city or taluka from the lists. The portal currently serves {JURISDICTION_STATE} only.
                  </p>
                )}
                <div className="citizen-form__grid">
                  <label>
                    <span>State <b aria-hidden="true">*</b></span>
                    <select name="state" value={address.state} onChange={updateAddress} required>
                      <option value="">Select state</option>
                      <option value={JURISDICTION_STATE}>{JURISDICTION_STATE}</option>
                    </select>
                  </label>
                  <label>
                    <span>District <b aria-hidden="true">*</b></span>
                    <select name="district" value={address.district} onChange={updateAddress} required>
                      <option value="">Select district</option>
                      {districts.map((district) => <option key={district} value={district}>{district}</option>)}
                    </select>
                  </label>
                  <label>
                    <span>City or taluka <b aria-hidden="true">*</b></span>
                    <select name="cityOrTaluka" value={address.cityOrTaluka} onChange={updateAddress} disabled={!address.district} required>
                      <option value="">{address.district ? "Select city or taluka" : "Select a district first"}</option>
                      {talukas.map((taluka) => <option key={taluka} value={taluka}>{taluka}</option>)}
                    </select>
                  </label>
                  <label><span>Village or ward</span><input name="villageOrWard" value={address.villageOrWard} onChange={updateAddress} maxLength={100} /></label>
                  <label className="citizen-form__wide"><span>Address line <b aria-hidden="true">*</b></span><input name="line" value={address.line} onChange={updateAddress} required maxLength={250} /></label>
                  <label><span>Landmark</span><input name="landmark" value={address.landmark} onChange={updateAddress} maxLength={250} /></label>
                  <label><span>PIN code <b aria-hidden="true">*</b></span><input name="pinCode" value={address.pinCode} onChange={updateAddress} inputMode="numeric" autoComplete="postal-code" maxLength={6} required /></label>
                </div>
              </fieldset>
              <div className="citizen-form__actions">
                <Button type="submit" loading={saving} loadingText="Saving changes…">Save Profile</Button>
                <Link to="/citizen/dashboard">Cancel</Link>
              </div>
            </form>

            <form className="citizen-form" onSubmit={handleEmailSubmit} aria-labelledby="profile-email-title">
              <h2 id="profile-email-title" className="citizen-profile__heading">Email address</h2>
              <p className="citizen-profile__hint">
                Your verified email is <strong>{user?.email}</strong>. To change it, enter the new address and your current password.
                We send a verification link to the new address, and nothing changes until you open it.
              </p>
              {emailError && <Alert title="Email address">{emailError}</Alert>}
              {emailNotice && <p className="citizen-notice" role="status">{emailNotice}</p>}
              <label>
                <span>New email address <b aria-hidden="true">*</b></span>
                <input type="email" value={emailForm.email} onChange={setEmailField("email")} autoComplete="email" maxLength={254} />
              </label>
              <label>
                <span>Current password <b aria-hidden="true">*</b></span>
                <input type="password" value={emailForm.currentPassword} onChange={setEmailField("currentPassword")} autoComplete="current-password" />
              </label>
              <div className="citizen-form__actions">
                <Button type="submit" variant="secondary" loading={emailBusy} loadingText="Sending link…">Send verification link</Button>
              </div>
            </form>

            <form className="citizen-form" onSubmit={handlePasswordSubmit} aria-labelledby="profile-password-title">
              <h2 id="profile-password-title" className="citizen-profile__heading">Change password</h2>
              <p className="citizen-profile__hint">After you change it, you stay signed in here and are signed out of your other devices.</p>
              {passwordError && <Alert title="Password">{passwordError}</Alert>}
              {passwordNotice && <p className="citizen-notice" role="status">{passwordNotice}</p>}
              <label>
                <span>Current password <b aria-hidden="true">*</b></span>
                <input type="password" value={passwordForm.currentPassword} onChange={setPasswordField("currentPassword")} autoComplete="current-password" />
              </label>
              <label>
                <span>New password <b aria-hidden="true">*</b></span>
                <input type="password" value={passwordForm.newPassword} onChange={setPasswordField("newPassword")} autoComplete="new-password" />
                <small>8 to 72 characters with a letter, a number and a symbol.</small>
              </label>
              <label>
                <span>Confirm new password <b aria-hidden="true">*</b></span>
                <input type="password" value={passwordForm.confirm} onChange={setPasswordField("confirm")} autoComplete="new-password" />
              </label>
              <div className="citizen-form__actions">
                <Button type="submit" variant="secondary" loading={passwordBusy} loadingText="Changing password…">Change password</Button>
              </div>
            </form>

            <form className="citizen-form danger-zone" onSubmit={handleDeleteSubmit} aria-labelledby="profile-delete-title">
              <h2 id="profile-delete-title" className="citizen-profile__heading">Delete account</h2>
              <p className="citizen-profile__hint">
                This removes your name, address, contact details and notifications and signs you out for good. Your past grievances
                stay on record without your personal details. You cannot delete the account while a grievance is still open.
              </p>
              {deleteError && <Alert title="Delete account">{deleteError}</Alert>}
              <label>
                <span>Password <b aria-hidden="true">*</b></span>
                <input type="password" value={deleteForm.password} onChange={(e) => setDeleteForm((c) => ({ ...c, password: e.target.value }))} autoComplete="current-password" />
              </label>
              <label>
                <span>Type DELETE to confirm <b aria-hidden="true">*</b></span>
                <input type="text" value={deleteForm.confirm} onChange={(e) => setDeleteForm((c) => ({ ...c, confirm: e.target.value }))} autoComplete="off" />
              </label>
              <div className="citizen-form__actions">
                <Button type="submit" variant="secondary" loading={deleteBusy} loadingText="Deleting…">Delete my account</Button>
              </div>
            </form>

            <ConfirmDialog
              open={deleteConfirmOpen}
              title="Delete your account permanently?"
              message="Your personal details and notifications will be removed and you will be signed out for good. This cannot be undone."
              confirmLabel="Yes, delete my account"
              busyLabel="Deleting…"
              cancelLabel="Keep my account"
              busy={deleteBusy}
              onCancel={() => setDeleteConfirmOpen(false)}
              onConfirm={handleDeleteConfirmed}
            />
          </>
        )}
      </section>
    </PortalLayout>
  );
}
