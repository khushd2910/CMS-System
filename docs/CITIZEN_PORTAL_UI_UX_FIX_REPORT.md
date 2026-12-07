# Citizen Portal UI/UX and Location Fix Report

**Date:** 2026-12-07  
**Status:** Requested UI and location changes implemented and verified with automated tests and focused browser checks. This is not a production-readiness certification.

## Summary

The public and citizen navigation, homepage access to services and announcements, mobile grievance stepper, and location lookup/display have been improved. Frontend and backend suites pass. A full live five-step grievance submission, real SMTP delivery, and real Cloudinary operations were not exercised in a browser.

> **Security update:** The later citizen security hardening removed the third-party postal lookup. PIN codes are now entered manually, so the postal-lookup descriptions and provider checks below record the earlier UI revision and are superseded by [CITIZEN_SECURITY_HARDENING_REPORT.md](./CITIZEN_SECURITY_HARDENING_REPORT.md).

## Changes made

### Navigation and citizen access

- Added role-aware dashboard links for anonymous visitors, citizens, administrators, and managers; added visible sign-out controls for authenticated users on desktop and mobile.
- Added citizen links for filing, history, notifications, tracking, and profile, plus an unread-notification badge that refreshes after read actions.
- Added a responsive mobile navigation drawer with Escape/backdrop closing, tab-focus containment and restoration, and background scroll locking.
- Kept protected routes behind role checks. A browser login test with mocked API responses confirmed a visitor choosing Dashboard is sent to Citizen Login and then to the citizen dashboard after sign-in.
- Removed the decorative profile-like header element and unprovided helpline placeholders from shared header/footer and homepage.

### Homepage and announcements

- Added the five-step grievance process, clearer service cards, a submission-guidelines section, and links to help and announcements.
- Added a public, paginated announcements page and working "View all announcements" links.
- Confirmed the announcements page handles an empty published-announcements response without a dead-end.
- Replaced the raw attachment accept-attribute display with readable accepted file types.

### Grievance wizard and location

- Replaced the narrow horizontal mobile stepper with a vertical five-step layout and an accessible current-step label. Completion is explicitly represented after submission.
- Added reverse lookup from a six-digit PIN and manual city/taluka-to-PIN lookup. Multiple offices require a citizen selection; the address is not sent to the postal provider.
- Added request cancellation, timeout/error feedback, third-party-provider disclosure, and continued manual entry when the service is unavailable.
- Clear locality, address, PIN, and other dependent fields when the selected district or city/taluka changes, preventing stale address combinations.
- Improved the grievance detail location summary to include district, locality, village/ward, and landmark, while avoiding duplicate location text already present in the address.
- Removed unreliable PIN-prefix matching from validation. Registration and profile updates still validate known Gujarat district/city combinations and six-digit PIN format.
- Changed the location dataset import to a regular static import, removing the ineffective-dynamic-import build warning.

## Findings and remaining risks

1. **PIN-to-area verification is not authoritative.** The app currently accepts Gujarat locations and six-digit PINs, but the backend has no complete canonical postal dataset to prove that a PIN belongs to the selected district/taluka. Approximate prefix rules were removed because they produced false matches. Citizens must review provider suggestions and manually entered values.
2. **Postal lookup depends on a third party.** `api.postalpincode.in` returned 23 post-office records for sample PIN `382220`, and a browser-origin fetch succeeded. This is not an official India Post integration or a service-level guarantee. Obtain organisational approval and assess provider reliability before production use.
3. **Jurisdiction is Gujarat-only in the grievance form.** The frontend and backend Gujarat datasets match exactly (34 districts and 278 city/taluka entries). No complete nationwide jurisdiction or postal dataset is included.
4. **No map/device geolocation integration was found or added.** Incident location remains a citizen-entered address with optional postal suggestions.
5. **No specific grievance/reference example was supplied for the reported location concern.** A related display issue was reproducible with a test address containing its own locality: the locality appeared twice in the summary. The shared formatter now removes that duplication.
6. **Production content remains incomplete.** Approved Privacy Policy and Terms and Conditions, organisation identity, support contacts, helpline, office hours, and retention policy still require the organisation's wording. No legal or official copy was invented.
7. **Other project-level decisions from the wider audit remain open:** whether Officers need accounts, the escalation recipient/levels/notifications and response workflow, approved SLA rules, and Manager PDF export. See [COMPLETE_PROJECT_TESTING_REPORT.md](./COMPLETE_PROJECT_TESTING_REPORT.md) and [REVIEW_REPORT.md](./REVIEW_REPORT.md) for broader findings.
8. **Operational integrations remain unverified.** Real SMTP delivery and Cloudinary upload/delete were not tested.
9. **Build performance warning remains.** The production build succeeds, but the main JavaScript chunk is about 728 kB minified (above Vite's 500 kB warning threshold). The ineffective `locations.js` dynamic-import warning is gone; code splitting remains a separate optimization.
10. **Phone/contact-number collection was intentionally not changed**, honoring the user's earlier exception.

## Verification

| Check | Result |
|---|---|
| `backend: npm run test:all` | Passed all 16 suites, including the citizen registration/profile, grievance workflow, and module tests. Database-backed suites used test databases (`cms_test` and `cms_escalation_test`). |
| `frontend: npm test` | Passed all 9 test programs (88 checks, including 21 citizen-flow checks). |
| `frontend: npm run build` | Passed. Only the large-main-chunk warning remains. |
| `git diff --check` | Passed; Git emitted only existing Windows LF/CRLF conversion notices. |
| Frontend/backend Gujarat dataset comparison | Exact match: 34 districts, 278 city/taluka entries. |
| Browser responsive smoke check | No horizontal overflow at 1920x1080, 1366x768, 1024x768, 768x1024, 390x844, or 360x800. |
| Mobile navigation | Verified focus enters the drawer, Tab remains contained, Escape/backdrop closes it, scroll lock is removed, and focus returns to the toggle. |
| Browser routing | Verified protected grievance route redirects to Citizen Login; mocked citizen login returned to the dashboard. Manager dashboard link was confirmed role-specific. |
| Browser location flow | With postal API responses mocked, verified PIN-to-office selection, city-to-PIN autofill, stale-field clearing, address preservation, and saving location details from Step 3 to Step 4 and back. |
| Postal provider browser request | Live cross-origin fetch for sample PIN `382220` returned HTTP 200 / `Success`; this does not establish production reliability or official status. |

The browser checks were targeted, not a complete end-to-end run of every citizen feature against production services. The broad automated suites passed, but they do not replace live SMTP/Cloudinary checks, approved policy content, or a full submission journey in the deployed environment.
