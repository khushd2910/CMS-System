# Grievance Redressal Portal – Frontend

## Reproducible setup

- Use Node 22.12 or newer. The repository pins `22.12.0` in `.nvmrc`.
- Install backend dependencies with `npm ci`, not an ad-hoc `npm install`, for a clean environment.
- Run `npm run test:admin` inside `backend/` for the sequential admin/backend suites. These suites share MongoDB test data and must not run concurrently.

React (Vite) frontend for the CMS project. Current modules include citizen registration/login, submission, tracking and notifications; admin grievance, department, manager, officer, reports, announcements, contact-inbox and activity-log modules; and department-manager grievance, officer-assignment, escalation and report modules.

## Run it

1. Start the backend (in `backend/`): `npm install`, create `backend/.env` from `.env.example`, then `npm run dev` (port 3000).
2. Start the frontend (in `frontend/`):

```bash
npm install
npm run dev
```

Open http://localhost:5173 (public portal home page).
In development, requests to `/api/...` are forwarded to the backend by Vite (see `vite.config.js`),
so no backend URL is hard-coded and CORS is not an issue.

`npm run build` creates a production build in `dist/`. For production set `VITE_API_BASE_URL` (see `.env.example`).

## Folder map

```
src/
  main.jsx, App.jsx        entry point and routes
  config/auth.config.js    allowed roles and post-login page
  services/                apiClient (fetch wrapper), authService (one function per endpoint), tokenStorage
  context/AuthContext.jsx  who is signed in (login / logout / restore session)
  utils/validators.js      email + password validation
  components/ui/           TextField, PasswordField, Button, Alert
  components/layout/       PortalHeader, NavBar, Breadcrumb, PortalFooter, PortalLayout, PortalEmblem
  components/ProtectedRoute.jsx
  pages/                   Citizen and staff pages, AdminDashboard, admin and manager modules, public information pages
  data/locations.js        State/District/Taluka choices; Gujarat includes all 34 districts and 265 talukas
  styles/                  tokens.css (colours/fonts), base, layout, form, login
```

## Citizen Registration notes

- Route: `/register`. Posts to `POST /api/auth/register`; the user remains a pending registration until the
  six-digit email verification code is accepted. Only then is a citizen account created and signed in.
- Registration requires name, email, address, PIN code, and acceptance of the Terms and Conditions and
  Privacy Policy. The backend stores the acceptance and its timestamp. Passwords require at least 8 characters,
  a letter, a number, and a symbol. English is the only supported site language.
- The location dropdown has all Gujarat districts and talukas; other states are still sample data.

## Admin Login notes

- Routes: `/admin/login`, `/admin/verify-otp`, and `/admin/dashboard` (`ProtectedRoute roles={["admin"]}`).
- Sign-in requires the CAPTCHA, email/password, and a one-time code emailed to the administrator. The token is not
  issued until the code is verified. OTPs expire after five minutes and can be resent after the cooldown.
- The admin token is kept in `sessionStorage` only (no "remember me"); passwords are never stored client-side and raw OTPs are not retained.
- The pending OTP challenge ID and its safe navigation metadata are kept in tab-scoped `sessionStorage`, so refreshing the verification page does not lose the challenge.
- Admins sign in with their **email**. The User model has no separate Admin ID field (`SUPPORTS_ADMIN_ID_LOGIN` in `config/auth.config.js`).
- The dashboard provides grievance totals, department workload, recent activity, urgent alerts, reports, grievance assignment,
  department/manager/officer management, announcements, contact-message inbox and activity logs. The age indicator is not an
  approved SLA. Manager password changes invalidate existing manager sessions.
- "Forgot Password?" links to `/forgot-password`. The backend awaits reset-email delivery, removes a newly issued token if delivery fails, and keeps responses generic to prevent account enumeration.

## Citizen Login notes

- Calls `GET /api/auth/captcha` and submits its one-use challenge with credentials to `POST /api/auth/login`.
- CAPTCHA challenges expire after five minutes. A new challenge is fetched after each failed attempt.

## Citizen Dashboard notes

- `/citizen/dashboard` shows account-scoped grievance totals, the latest three grievances and notifications.
- Quick services link to grievance submission, reference tracking, paginated history, and profile updates. Detail pages show the current status and its history; notifications can be marked read.
- Dashboard totals come from `GET /api/grievances/dashboard`; grievance lists and details use the same citizen ownership checks as the API.
- Profile updates allow a citizen to change their name and address. The verified email address cannot be edited from this page.

## Department Manager Login notes

- Routes: `/manager/login`, `/manager/dashboard`, department grievance management, progress monitoring, officer work distribution,
  escalation records and department reports (`roles={["manager"]}`).
- `components/auth/StaffLoginPage.jsx` is the shared page behind both staff logins; `pages/AdminLogin.jsx` and
  `pages/ManagerLogin.jsx` are thin wrappers that pass wording, role and endpoint.
- Calls `POST /api/auth/manager-login` (CAPTCHA from `GET /api/auth/captcha`). Managers sign in with their email
  (`SUPPORTS_MANAGER_ID_LOGIN` in `config/auth.config.js` is false: there is no Manager ID field yet).

## Citizen login / verification notes

- Citizen login sends `{ identifier, password }` (registered email address). Staff accounts are refused by the backend with the generic wrong-password answer.
- A signed-in person who opens `/login` or `/register` is sent to their own role's landing page (`homePathForRole`).
- `/verify-email` verifies the email code and signs the citizen in after the account is created. `/verify-email/:token` remains for older email verification links.

## Public contact

- `/contact` presents organisation-supplied contact details as placeholders when the organisation has not supplied official values.
- The contact form submits to `POST /api/contact`, limited to five messages per visitor per 15 minutes. Administrators review and update submissions from the Contact Messages section of the admin dashboard.

## Deploying the React app (BrowserRouter)

The app uses `BrowserRouter`, so links such as `/reset-password/:token` only exist inside the browser. The web server
must answer every path that is not a real file with `index.html`; otherwise a refresh or an emailed link returns 404.
(`npm run dev` and `npm run preview` already do this.) Use the one that matches your host:

- Netlify / Cloudflare Pages: `public/_redirects` is copied into `dist/` by the build. Nothing else to do.
- Vercel: `vercel.json` in this folder.
- nginx: inside the `server` block that serves `dist/`:

      location / {
        try_files $uri /index.html;
      }

Requests to `/api` must still reach the backend (reverse proxy, or set `VITE_API_BASE_URL` at build time).
