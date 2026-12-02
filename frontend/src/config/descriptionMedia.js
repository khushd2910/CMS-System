// Settings for Step 4 (Description & Media) of the new-grievance form.
// File types, the size limit and the file count come from utils/attachmentRules.js, which mirrors what the
// backend accepts (backend/controller/attachment.controller.js). They are not repeated here.

// The title limits match the backend (backend/utils/grievance-input.js: 5-120). The description maximum must stay
// below the backend's 5000; the server checks both again.
export const TITLE_MIN = 5;
export const TITLE_MAX = 120;
export const DESCRIPTION_MIN = 50;
export const DESCRIPTION_MAX = 2000;

// These three have no backend field yet, so the limits are form-only.
export const REMARKS_MAX = 1000;
export const EXPECTED_RESOLUTION_MAX = 1000;
export const EVIDENCE_DESCRIPTION_MAX = 300;
