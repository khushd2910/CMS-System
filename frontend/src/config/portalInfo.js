// Organisation-specific details for the public pages (About, Services, Policies, Contact).
//
// IMPORTANT: nothing here may be invented. A value of `null` means "the organisation has not supplied this yet":
// the public pages then show a clearly labelled "to be provided" placeholder instead of made-up text.
// The helpline is filled in. Fill the other fields in below once the official information is approved; the pages pick it up automatically.
//
export const PORTAL_NAME = "National Grievance Redressal Portal – Demo";
export const DEMO_NOTICE = "Demonstration Portal – Not an Official Government Website";

export const PORTAL_INFO = {
  helpline: "1947", // national helpline given in the project specification (also quoted in the account-security email)
  // ---- To be supplied by the organisation (leave null until approved) ----
  organisationName: null,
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
  helpline: "Official public helpline number",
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
