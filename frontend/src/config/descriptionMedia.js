// Settings for Step 4 (Description & Media) of the new-grievance form.
// File types, the size limit and the file count come from utils/attachmentRules.js, which mirrors what the
// backend accepts (backend/controller/attachment.controller.js). They are not repeated here.

// Keep these limits aligned with backend/utils/grievance-input.js; the server checks them again.
export const TITLE_MIN = 5;
export const TITLE_MAX = 120;
export const DESCRIPTION_MIN = 50;
export const DESCRIPTION_MAX = 2000;

// These fields are stored in the backend submissionDetails object and validated again by the server.
export const REMARKS_MAX = 1000;
export const EXPECTED_RESOLUTION_MAX = 1000;
export const EVIDENCE_DESCRIPTION_MAX = 300;
