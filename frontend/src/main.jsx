import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { BrowserRouter } from "react-router-dom";
import "@fontsource/roboto/400.css";
import "@fontsource/roboto/500.css";
import "@fontsource/roboto/700.css";
import "./styles/tokens.css";
import "./styles/base.css";
import "./styles/layout.css";
import "./styles/form.css";
import "./styles/login.css";
import "./styles/register.css";
import "./styles/admin.css";
import "./styles/admin-dashboard.css";
import "./styles/admin-reports.css";
import "./styles/admin-departments.css";
import "./styles/admin-officers.css";
import "./styles/announcements.css";
import "./styles/manager-dashboard.css";
import "./styles/manager-officers.css";
import "./styles/manager-escalations.css";
import "./styles/citizen-dashboard.css";
import "./styles/attachments.css";
import "./styles/grievance-wizard.css";
import "./styles/public-pages.css";
import "./styles/home.css";
import App from "./App";
import { AuthProvider } from "./context/AuthContext";

createRoot(document.getElementById("root")).render(
  <StrictMode>
    <BrowserRouter>
      <AuthProvider>
        <App />
      </AuthProvider>
    </BrowserRouter>
  </StrictMode>
);
