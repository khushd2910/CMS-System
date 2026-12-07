import { useEffect, useRef, useState } from "react";
import { Navigate, useNavigate } from "react-router-dom";
import { Info, MapPin } from "lucide-react";
import Button from "../../components/ui/Button";
import FormErrorSummary from "../../components/ui/FormErrorSummary";
import WizardFrame, { DASHBOARD_PATH } from "../../components/grievance/WizardFrame";
import ConfirmDialog from "../../components/grievance/ConfirmDialog";
import { useAuth } from "../../context/AuthContext";
import { useGrievanceDraft } from "../../hooks/useGrievanceDraft";
import { JURISDICTION_STATE, LOCATION_LIMITS, LOCATION_TYPES } from "../../config/locationDetails";
import { LOCATIONS } from "../../data/locations";
import { formatLocationSummary, validateLocationDetails } from "../../utils/locationDetails";
import { postalDirectoryService } from "../../services/postalDirectoryService";
import { matchPostalOffice, postalOfficeMatchesDistrict, uniquePostalOffices } from "../../utils/postalLookup";
import { STEP1_PATH } from "./NewGrievancePersonalDetails";
import { STEP2_PATH } from "./NewGrievanceCategoryDepartment";

export const STEP3_PATH = "/citizen/grievances/new/location";
export const NEXT_STEP_PATH = "/citizen/grievances/new/description";
const DRAFT_KEY = "locationDetails";
const FIELD_ORDER = ["district", "cityOrTaluka", "villageOrWard", "locality", "address", "pinCode", "landmark", "additionalDetails", "locationType"];

// Step 3 of 5: Location Details.
// The portal's supported jurisdiction is Gujarat. Postal suggestions use a third-party lookup only on request
// (city search) or after a complete PIN is entered; the full address is never sent. Draft answers survive step changes.
export default function NewGrievanceLocationDetails() {
  const navigate = useNavigate();
  const { user } = useAuth();
  const { draft, saveStep, clearDraft } = useGrievanceDraft(user?.id);
  const saved = draft[DRAFT_KEY] || {};

  const [form, setForm] = useState({
    district: saved.district || "",
    cityOrTaluka: saved.cityOrTaluka || "",
    villageOrWard: saved.villageOrWard || "",
    locality: saved.locality || "",
    address: saved.address || "",
    pinCode: saved.pinCode || "",
    landmark: saved.landmark || "",
    additionalDetails: saved.additionalDetails || "",
    locationType: saved.locationType || "",
  });
  const [locations, setLocations] = useState({}); // { District: [taluka, ...] } for JURISDICTION_STATE
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
  const [reloadKey, setReloadKey] = useState(0);
  const [errors, setErrors] = useState({});
  const [postalLookup, setPostalLookup] = useState({ status: "idle", kind: "", message: "", offices: [], selected: "" });
  const [confirmingCancel, setConfirmingCancel] = useState(false);
  const leavingRef = useRef(false); // true once the citizen cancelled, so the "earlier steps first" guard stays out of the way
  const postalLookupController = useRef(null);
  const skipPinLookup = useRef(false);
  const refs = {
    district: useRef(null), cityOrTaluka: useRef(null), villageOrWard: useRef(null), locality: useRef(null), address: useRef(null),
    pinCode: useRef(null), landmark: useRef(null), additionalDetails: useRef(null), locationType: useRef(null),
  };

  useEffect(() => {
    setLoading(true);
    setLoadError("");
    try {
      const state = LOCATIONS[JURISDICTION_STATE];
      if (!state) throw new Error(`No location data is available for ${JURISDICTION_STATE}.`);
      setLocations(state);
      setForm((current) => {
        const districtOk = Boolean(state[current.district]);
        const talukaOk = districtOk && state[current.district].includes(current.cityOrTaluka);
        if (districtOk && (talukaOk || !current.cityOrTaluka)) return current;
        return {
          ...current,
          district: districtOk ? current.district : "",
          cityOrTaluka: "",
          villageOrWard: "",
          locality: "",
          address: "",
          pinCode: "",
          landmark: "",
          additionalDetails: "",
        };
      });
    } catch (error) {
      setLoadError(error.message || "Location data could not be loaded.");
    } finally {
      setLoading(false);
    }
  }, [reloadKey]);

  useEffect(() => {
    if (skipPinLookup.current) {
      skipPinLookup.current = false;
      return undefined;
    }
    if (!/^[1-9]\d{5}$/.test(form.pinCode) || !Object.keys(locations).length) return undefined;
    let active = true;
    const controller = new AbortController();
    postalLookupController.current?.abort();
    postalLookupController.current = controller;
    const timer = setTimeout(async () => {
      setPostalLookup({ status: "loading", kind: "pin", message: "Checking this PIN code in the postal directory…", offices: [], selected: "" });
      try {
        const results = uniquePostalOffices((await postalDirectoryService.byPinCode(form.pinCode, { signal: controller.signal }))
          .filter((office) => office.country === "India" && office.state === JURISDICTION_STATE));
        if (!active) return;
        if (!results.length) {
          setPostalLookup({ status: "not-found", kind: "pin", message: "No matching postal entry was found. You can enter the district and city or taluka manually.", offices: [], selected: "" });
          return;
        }
        const matches = results.map((office) => matchPostalOffice(office, locations));
        const districtMatches = [...new Set(matches.filter(Boolean).map((match) => match.district))];
        const cityMatches = [...new Set(matches.filter((match) => match?.cityOrTaluka).map((match) => `${match.district}|${match.cityOrTaluka}`))];
        setForm((current) => {
          const district = current.district || (districtMatches.length === 1 ? districtMatches[0] : "");
          const city = current.cityOrTaluka || (
            cityMatches.length === 1 && cityMatches[0].startsWith(`${district}|`)
              ? cityMatches[0].slice(district.length + 1)
              : ""
          );
          return { ...current, district, cityOrTaluka: city };
        });
        const suggestedCity = cityMatches.length === 1 ? cityMatches[0].split("|")[1] : "";
        const conflicting = Boolean(
          (districtMatches.length === 1 && form.district && form.district !== districtMatches[0]) ||
          (suggestedCity && form.cityOrTaluka && form.cityOrTaluka !== suggestedCity)
        );
        const message = conflicting
          ? `The postal directory suggests ${districtMatches[0] || suggestedCity}. Your current selection was kept; choose a postal area below to apply the directory result, or correct the fields manually.`
          : results.length > 1
            ? "Choose the matching post office to fill the location details. Your address text is kept."
            : "Postal location found. Review the suggested district and city or taluka.";
        setPostalLookup({ status: "found", kind: "pin", message, offices: results, selected: "", requiresChoice: conflicting });
        if (results.length === 1 && !conflicting) applyPostalOffice(results[0], "pin");
      } catch (error) {
        if (active && !controller.signal.aborted) {
          setPostalLookup({ status: "error", kind: "pin", message: error.message || "Postal lookup is unavailable. You can enter the location manually.", offices: [], selected: "" });
        }
      }
    }, 450);
    return () => {
      active = false;
      clearTimeout(timer);
      controller.abort();
    };
  }, [form.pinCode, locations]);

  useEffect(() => () => postalLookupController.current?.abort(), []);

  // Steps 1 and 2 must be done first (for example if someone opens this address directly).
  if (!leavingRef.current) {
    if (!draft.personalDetails) return <Navigate to={STEP1_PATH} replace />;
    if (!draft.categoryDepartment) return <Navigate to={STEP2_PATH} replace />;
  }

  const districts = Object.keys(locations);
  const talukas = locations[form.district] || [];
  const summary = formatLocationSummary(form, JURISDICTION_STATE);
  const dataUnavailable = loading || Boolean(loadError);

  function change(event) {
    const { name, value } = event.target;
    // PIN code: digits only, at most six.
    const next = name === "pinCode" ? value.replace(/\D/g, "").slice(0, 6) : value;
    setForm((current) => {
      const updated = { ...current, [name]: next };
      if (name === "district") {
        updated.cityOrTaluka = "";
        updated.villageOrWard = "";
        updated.locality = "";
        updated.address = "";
        updated.pinCode = "";
        updated.landmark = "";
        updated.additionalDetails = "";
      }
      if (name === "cityOrTaluka") {
        updated.villageOrWard = "";
        updated.locality = "";
        updated.address = "";
        updated.pinCode = "";
        updated.landmark = "";
        updated.additionalDetails = "";
      }
      return updated;
    });
    if (name === "district" || name === "cityOrTaluka" || name === "pinCode") {
      postalLookupController.current?.abort();
      setPostalLookup({ status: "idle", kind: "", message: "", offices: [], selected: "" });
    }
    setErrors((current) => ({ ...current, [name]: "", ...(name === "district" ? { cityOrTaluka: "" } : {}) }));
  }

  function applyPostalOffice(office, kind) {
    const match = matchPostalOffice(office, locations);
    if (kind === "city" && office.pinCode !== form.pinCode) skipPinLookup.current = true;
    setForm((current) => {
      const district = match?.district || current.district;
      const cityOrTaluka = match?.cityOrTaluka ||
        (match?.district && current.district !== match.district ? "" : current.cityOrTaluka);
      return {
        ...current,
        district,
        cityOrTaluka,
        locality: office.name || current.locality,
        pinCode: office.pinCode || current.pinCode,
      };
    });
    setErrors((current) => ({ ...current, district: "", cityOrTaluka: "", locality: "", pinCode: "" }));
    setPostalLookup((current) => ({
      ...current,
      status: "selected",
      kind,
      selected: String(current.offices.indexOf(office)),
      requiresChoice: false,
      message: match
        ? `Selected ${office.name}. Verify the address before continuing.`
        : `The postal directory lists ${office.district}, which is not in this portal's current location list. Choose the district and city or taluka manually.`,
    }));
  }

  async function lookupCityPinCodes() {
    if (!form.district || !form.cityOrTaluka) {
      setPostalLookup({ status: "error", kind: "city", message: "Select a district and city or taluka first.", offices: [], selected: "" });
      return;
    }
    postalLookupController.current?.abort();
    const controller = new AbortController();
    postalLookupController.current = controller;
    setPostalLookup({ status: "loading", kind: "city", message: "Finding matching post offices…", offices: [], selected: "" });
    try {
      const results = uniquePostalOffices((await postalDirectoryService.byPostOffice(form.cityOrTaluka, { signal: controller.signal }))
        .filter((office) => postalOfficeMatchesDistrict(office, form.district)));
      if (controller.signal.aborted) return;
      if (!results.length) {
        setPostalLookup({ status: "not-found", kind: "city", message: "No PIN code match was found for this city or taluka. You can enter a known PIN code manually.", offices: [], selected: "" });
        return;
      }
      const pinCodes = [...new Set(results.map((office) => office.pinCode))];
      if (pinCodes.length === 1 && !form.pinCode) {
        skipPinLookup.current = true;
        setForm((current) => ({ ...current, pinCode: pinCodes[0] }));
      }
      setPostalLookup({
        status: "found",
        kind: "city",
        message: pinCodes.length === 1
          ? `One PIN code was found for this selection: ${pinCodes[0]}.`
          : "More than one PIN code serves this city or taluka. Choose the post office that matches your locality.",
        offices: results,
        selected: results.length === 1 ? "0" : "",
      });
      if (results.length === 1) applyPostalOffice(results[0], "city");
    } catch (error) {
      if (!controller.signal.aborted) {
        setPostalLookup({ status: "error", kind: "city", message: error.message || "Postal lookup is unavailable. You can enter the PIN code manually.", offices: [], selected: "" });
      }
    }
  }

  function selectPostalOffice(event) {
    const office = postalLookup.offices[Number(event.target.value)];
    if (office) applyPostalOffice(office, postalLookup.kind);
  }

  function currentValues() {
    const text = (value) => value.trim();
    return {
      state: JURISDICTION_STATE,
      district: form.district,
      cityOrTaluka: form.cityOrTaluka,
      villageOrWard: text(form.villageOrWard),
      locality: text(form.locality),
      address: text(form.address),
      pinCode: text(form.pinCode),
      landmark: text(form.landmark),
      additionalDetails: text(form.additionalDetails),
      locationType: form.locationType,
    };
  }

  function handleSubmit(event) {
    event.preventDefault();
    if (dataUnavailable) return;
    const found = validateLocationDetails(form, locations);
    setErrors(found);
    const firstInvalid = FIELD_ORDER.find((field) => found[field]);
    if (firstInvalid) {
      refs[firstInvalid].current?.focus();
      return;
    }
    saveStep(DRAFT_KEY, currentValues());
    navigate(NEXT_STEP_PATH);
  }

  // Going back keeps what was typed, without checking it: the person is not finished yet.
  function handlePrevious() {
    saveStep(DRAFT_KEY, currentValues());
    navigate(STEP2_PATH);
  }

  function confirmCancel() {
    leavingRef.current = true;
    clearDraft();
    navigate(DASHBOARD_PATH);
  }

  const invalid = (field) => (errors[field] ? "true" : undefined);
  const describedBy = (field, extra) => [errors[field] ? `gw-${field}-error` : null, extra].filter(Boolean).join(" ") || undefined;
  const fieldError = (field) => errors[field] && <p className="gw-error" id={`gw-${field}-error`} role="alert">{errors[field]}</p>;
  const counter = (value, max) => <p className={`gw-note gw-counter${value.length >= max ? " gw-counter--full" : ""}`}>{value.length}/{max} characters</p>;

  return (
    <WizardFrame currentStep={3}>
      <div className="gw-card">
        <form className="gw-form" onSubmit={handleSubmit} noValidate aria-labelledby="gw-form-title">
          <h2 id="gw-form-title">Grievance Location Information</h2>
          <p className="gw-note">This form currently accepts incident locations in {JURISDICTION_STATE}.</p>
          <FormErrorSummary errors={errors} />

          {loadError && (
            <div className="gw-load-error">
              <p role="alert">Could not load location data: {loadError}</p>
              <Button type="button" variant="secondary" onClick={() => setReloadKey((key) => key + 1)}>Try again</Button>
            </div>
          )}
          {loading && (
            <p className="gw-status" role="status">Loading location data…</p>
          )}

          <fieldset className="gw-section">
            <legend>Basic Location Information</legend>
            <div className="gw-grid">
              <div className="gw-field">
                <label htmlFor="gw-district">District <b aria-hidden="true">*</b></label>
                <select id="gw-district" name="district" ref={refs.district} value={form.district} onChange={change}
                  disabled={dataUnavailable} aria-required="true" aria-invalid={invalid("district")} aria-describedby={describedBy("district")}>
                  <option value="">{loading ? "Loading districts…" : "Select a district"}</option>
                  {districts.map((district) => <option key={district} value={district}>{district}</option>)}
                </select>
                {fieldError("district")}
              </div>

              <div className="gw-field">
                <label htmlFor="gw-cityOrTaluka">Taluka / City <b aria-hidden="true">*</b></label>
                <select id="gw-cityOrTaluka" name="cityOrTaluka" ref={refs.cityOrTaluka} value={form.cityOrTaluka} onChange={change}
                  disabled={dataUnavailable || !form.district} aria-required="true" aria-invalid={invalid("cityOrTaluka")} aria-describedby={describedBy("cityOrTaluka")}>
                  <option value="">{form.district ? "Select a taluka or city" : "Select a district first"}</option>
                  {talukas.map((taluka) => <option key={taluka} value={taluka}>{taluka}</option>)}
                </select>
                {fieldError("cityOrTaluka")}
                <button
                  type="button"
                  className="gw-postal-action"
                  disabled={dataUnavailable || !form.district || !form.cityOrTaluka || postalLookup.status === "loading"}
                  onClick={lookupCityPinCodes}
                >
                  Find PIN code options
                </button>
              </div>

              <div className="gw-field">
                <label htmlFor="gw-villageOrWard">Village / Ward</label>
                <input id="gw-villageOrWard" name="villageOrWard" type="text" ref={refs.villageOrWard} value={form.villageOrWard} onChange={change}
                  maxLength={LOCATION_LIMITS.villageOrWardMax} placeholder="Enter village name or ward number" autoComplete="off"
                  aria-invalid={invalid("villageOrWard")} aria-describedby={describedBy("villageOrWard")} />
                {fieldError("villageOrWard")}
              </div>

              <div className="gw-field">
                <label htmlFor="gw-locality">Area / Locality</label>
                <input id="gw-locality" name="locality" type="text" ref={refs.locality} value={form.locality} onChange={change}
                  maxLength={LOCATION_LIMITS.localityMax} placeholder="Enter area or locality" autoComplete="off"
                  aria-invalid={invalid("locality")} aria-describedby={describedBy("locality")} />
                {fieldError("locality")}
              </div>
            </div>
          </fieldset>

          <fieldset className="gw-section">
            <legend>Complete Incident Address</legend>
            <div className="gw-grid">
              <div className="gw-field gw-field--wide">
                <label htmlFor="gw-address">Complete Incident Address <b aria-hidden="true">*</b></label>
                <textarea id="gw-address" name="address" ref={refs.address} rows={4} maxLength={LOCATION_LIMITS.addressMax}
                  value={form.address} onChange={change} placeholder="Enter the complete address where the issue occurred."
                  aria-required="true" aria-invalid={invalid("address")} aria-describedby={describedBy("address")} />
                {fieldError("address")}
                {counter(form.address, LOCATION_LIMITS.addressMax)}
              </div>

              <div className="gw-field">
                <label htmlFor="gw-pinCode">PIN Code</label>
                <input id="gw-pinCode" name="pinCode" type="text" inputMode="numeric" ref={refs.pinCode} value={form.pinCode} onChange={change}
                  maxLength={6} placeholder="6-digit PIN code" autoComplete="postal-code"
                  aria-invalid={invalid("pinCode")} aria-describedby={describedBy("pinCode")} />
                {fieldError("pinCode")}
                <small className="gw-note">Entering six digits looks up matching postal areas automatically.</small>
              </div>

              {(postalLookup.offices.length > 1 || postalLookup.requiresChoice) && (
                <div className="gw-field gw-field--wide">
                  <label htmlFor="gw-postal-office">Choose the post office that matches the incident locality</label>
                  <select id="gw-postal-office" value={postalLookup.selected} onChange={selectPostalOffice}>
                    <option value="">Select a post office</option>
                    {postalLookup.offices.map((office, index) => (
                      <option key={`${office.name}-${office.pinCode}-${index}`} value={String(index)}>
                        {office.name} — {office.district}, {office.state} ({office.pinCode})
                      </option>
                    ))}
                  </select>
                </div>
              )}
              {postalLookup.message && (
                <p className={`gw-postal-status${postalLookup.status === "error" ? " gw-postal-status--error" : ""}`}
                  role={postalLookup.status === "error" ? "alert" : "status"} aria-live="polite">
                  {postalLookup.message}
                </p>
              )}
              <p className="gw-note gw-field--wide">
                Postal suggestions come from a third-party directory and may be unavailable or incomplete. Only the PIN code or selected city/taluka is sent for lookup; verify the location before submitting. Manual entry remains available.
              </p>

              <div className="gw-field">
                <label htmlFor="gw-landmark">Landmark</label>
                <input id="gw-landmark" name="landmark" type="text" ref={refs.landmark} value={form.landmark} onChange={change}
                  maxLength={LOCATION_LIMITS.landmarkMax} placeholder="e.g. Near Government Hospital, Main Bus Stand" autoComplete="off"
                  aria-invalid={invalid("landmark")} aria-describedby={describedBy("landmark")} />
                {fieldError("landmark")}
              </div>

              <div className="gw-field gw-field--wide">
                <label htmlFor="gw-additionalDetails">Additional Location Details</label>
                <textarea id="gw-additionalDetails" name="additionalDetails" ref={refs.additionalDetails} rows={3} maxLength={LOCATION_LIMITS.additionalDetailsMax}
                  value={form.additionalDetails} onChange={change} placeholder="Directions or anything else that helps the department find the place."
                  aria-invalid={invalid("additionalDetails")} aria-describedby={describedBy("additionalDetails")} />
                {fieldError("additionalDetails")}
                {counter(form.additionalDetails, LOCATION_LIMITS.additionalDetailsMax)}
              </div>
            </div>
          </fieldset>

          <fieldset className="gw-section">
            <legend>Location Identification</legend>
            <div className="gw-grid">
              <div className="gw-field">
                <label htmlFor="gw-locationType">Location Type</label>
                <select id="gw-locationType" name="locationType" ref={refs.locationType} value={form.locationType} onChange={change}
                  aria-invalid={invalid("locationType")} aria-describedby={describedBy("locationType")}>
                  <option value="">Select the location type</option>
                  {LOCATION_TYPES.map((type) => <option key={type} value={type}>{type}</option>)}
                </select>
                {fieldError("locationType")}
              </div>
            </div>
          </fieldset>

          <div className="gw-actions">
            <Button type="button" variant="secondary" onClick={handlePrevious}>Previous</Button>
            <Button type="submit" disabled={dataUnavailable}>Save &amp; Proceed</Button>
            <Button type="button" variant="secondary" onClick={() => setConfirmingCancel(true)}>Cancel</Button>
          </div>
        </form>

        <aside className="gw-aside" aria-label="Location information">
          <div className="gw-aside__note">
            <MapPin size={20} aria-hidden="true" />
            <div>
              <h3>Location Information</h3>
              <p>Please provide the correct location of the incident. This will help the concerned department identify the affected area and take appropriate action.</p>
              <p>There is no map or device-location dependency in this form. You can review and correct all entered location details before submission.</p>
            </div>
          </div>
          <div className="gw-aside__note gw-aside__note--tip">
            <Info size={20} aria-hidden="true" />
            <div>
              <h3>Tip</h3>
              <p>This is where the issue happened, which may be different from your home address. Include a nearby landmark if you can.</p>
            </div>
          </div>
          {form.address.trim() && (
            <div className="gw-department" aria-live="polite">
              <p className="gw-department__name">Location summary</p>
              <p>{summary}</p>
              {form.locationType && <p>Type: {form.locationType}</p>}
            </div>
          )}
        </aside>
      </div>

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
