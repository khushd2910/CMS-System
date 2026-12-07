// Organisation-specific details for the public pages (About, Services, Policies, Contact).
//
// IMPORTANT: nothing here may be invented. A value of `null` means "the organisation has not supplied this yet":
// the public pages then show a clearly labelled "to be provided" placeholder instead of made-up text.
// Fill a field in below once the official information is approved; the pages pick it up automatically.
//
// The helpline number is already shown in the portal header/footer from the original design (wireframe),
// so it is reused here as-is.

export const PORTAL_NAME = "Grievance Redressal Portal";

export const PORTAL_INFO = {
  helpline: "1947",
  // ---- To be supplied by the organisation (leave null until approved) ----
  organisationName: null, // e.g. the official name of the government body that runs the portal
  supportEmail: null,
  supportPhone: null, // a number other than the helpline above, if any
  postalAddress: null,
  officeHours: null,
  grievanceOfficer: null, // name / designation of the nodal or appellate authority
  officialPrivacyPolicy: null, // official privacy policy text (or a link) approved by the organisation
  officialTerms: null, // official terms and conditions text (or a link)
  dataRetentionPeriod: null,
};

// Where each placeholder is described, so the organisation knows exactly what to send.
export const REQUIRED_INFORMATION = {
  organisationName: "Official name of the organisation that operates the portal",
  supportEmail: "Official support email address",
  supportPhone: "Official support telephone number (if different from the helpline)",
  postalAddress: "Official postal address of the grievance cell / nodal office",
  officeHours: "Office or helpline hours",
  grievanceOfficer: "Name and designation of the nodal / appellate grievance authority",
  officialPrivacyPolicy: "Official, approved privacy policy text",
  officialTerms: "Official, approved terms and conditions",
  dataRetentionPeriod: "How long grievance and account data is kept",
  officialVision: "Official vision statement of the portal",
};
