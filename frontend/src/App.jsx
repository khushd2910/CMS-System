import { lazy, Suspense } from "react";
import { Navigate, Route, Routes } from "react-router-dom";
import CitizenLogin from "./pages/CitizenLogin";
import CitizenRegister from "./pages/CitizenRegister";
import ForgotPassword from "./pages/ForgotPassword";
import ResetPassword from "./pages/ResetPassword";
import AdminLogin from "./pages/AdminLogin";
import ManagerLogin from "./pages/ManagerLogin";
import OfficerLogin from "./pages/OfficerLogin";
import VerifyEmail from "./pages/VerifyEmail";
import VerifyEmailChange from "./pages/VerifyEmailChange";
import Home from "./pages/public/Home";
import ProtectedRoute from "./components/ProtectedRoute";
import { useAuth } from "./context/AuthContext";
import { ADMIN_LOGIN_PATH, ADMIN_PORTAL_ROLES, MANAGER_LOGIN_PATH, MANAGER_PORTAL_ROLES, OFFICER_LOGIN_PATH, OFFICER_PORTAL_ROLES } from "./config/auth.config";

// Pages are loaded when first visited, so a citizen never downloads the admin and manager screens (and the reverse).
const AdminDashboard = lazy(() => import("./pages/AdminDashboard"));
const AdminOtpVerification = lazy(() => import("./pages/AdminOtpVerification"));
const ManagerDashboard = lazy(() => import("./pages/ManagerDashboard"));
const ManagerGrievances = lazy(() => import("./pages/manager/ManagerGrievances"));
const ManagerGrievanceDetail = lazy(() => import("./pages/manager/ManagerGrievanceDetail"));
const ManagerProgressMonitoring = lazy(() => import("./pages/manager/ManagerProgressMonitoring"));
const ManagerOfficers = lazy(() => import("./pages/manager/ManagerOfficers"));
const ManagerReports = lazy(() => import("./pages/manager/ManagerReports"));
const ManagerEscalations = lazy(() => import("./pages/manager/ManagerEscalations"));
const OfficerDashboard = lazy(() => import("./pages/OfficerDashboard"));
const CitizenDashboard = lazy(() => import("./pages/CitizenDashboard"));
const CitizenGrievanceHistory = lazy(() => import("./pages/citizen/CitizenGrievanceHistory"));
const CitizenGrievanceDetail = lazy(() => import("./pages/citizen/CitizenGrievanceDetail"));
const NewGrievancePersonalDetails = lazy(() => import("./pages/citizen/NewGrievancePersonalDetails"));
const NewGrievanceCategoryDepartment = lazy(() => import("./pages/citizen/NewGrievanceCategoryDepartment"));
const NewGrievanceLocationDetails = lazy(() => import("./pages/citizen/NewGrievanceLocationDetails"));
const NewGrievanceDescriptionMedia = lazy(() => import("./pages/citizen/NewGrievanceDescriptionMedia"));
const NewGrievanceReviewSubmit = lazy(() => import("./pages/citizen/NewGrievanceReviewSubmit"));
const CitizenNotifications = lazy(() => import("./pages/citizen/CitizenNotifications"));
const CitizenProfile = lazy(() => import("./pages/citizen/CitizenProfile"));
const CitizenTrackGrievance = lazy(() => import("./pages/citizen/CitizenTrackGrievance"));
const PublicTrack = lazy(() => import("./pages/public/PublicTrack"));
const ComingSoon = lazy(() => import("./pages/ComingSoon"));
const AboutUs = lazy(() => import("./pages/public/AboutUs"));
const Services = lazy(() => import("./pages/public/Services"));
const Policies = lazy(() => import("./pages/public/Policies"));
const ContactUs = lazy(() => import("./pages/public/ContactUs"));
const PublicAnnouncements = lazy(() => import("./pages/public/PublicAnnouncements"));

export default function App() {
  const { status } = useAuth();

  // Wait for the saved-token check so a signed-in person never sees a flash of the login form.
  if (status === "checking") return <p className="page-status" role="status">Loading…</p>;

  return (
    <Suspense fallback={<p className="page-status" role="status">Loading…</p>}>
    <Routes>
      <Route path="/" element={<Home />} />
      <Route path="/login" element={<CitizenLogin />} />
      <Route path="/track" element={<PublicTrack />} />
      <Route path="/verify-email" element={<VerifyEmail />} />
      <Route path="/verify-email-change/:token" element={<VerifyEmailChange />} />
      <Route
        path="/citizen/dashboard"
        element={
          <ProtectedRoute roles={["citizen"]}>
            <CitizenDashboard />
          </ProtectedRoute>
        }
      />
      <Route
        path="/citizen/grievances/new"
        element={<Navigate to="/citizen/grievances/new/personal-details" replace />}
      />
      {/* New grievance form, Steps 1-5. */}
      <Route
        path="/citizen/grievances/new/personal-details"
        element={<ProtectedRoute roles={["citizen"]}><NewGrievancePersonalDetails /></ProtectedRoute>}
      />
      <Route
        path="/citizen/grievances/new/category"
        element={<ProtectedRoute roles={["citizen"]}><NewGrievanceCategoryDepartment /></ProtectedRoute>}
      />
      <Route
        path="/citizen/grievances/new/location"
        element={<ProtectedRoute roles={["citizen"]}><NewGrievanceLocationDetails /></ProtectedRoute>}
      />
      <Route
        path="/citizen/grievances/new/description"
        element={<ProtectedRoute roles={["citizen"]}><NewGrievanceDescriptionMedia /></ProtectedRoute>}
      />
      <Route
        path="/citizen/grievances/new/review"
        element={<ProtectedRoute roles={["citizen"]}><NewGrievanceReviewSubmit /></ProtectedRoute>}
      />
      <Route
        path="/citizen/grievances"
        element={<ProtectedRoute roles={["citizen"]}><CitizenGrievanceHistory /></ProtectedRoute>}
      />
      <Route
        path="/citizen/grievances/:id"
        element={<ProtectedRoute roles={["citizen"]}><CitizenGrievanceDetail /></ProtectedRoute>}
      />
      <Route
        path="/citizen/track"
        element={<ProtectedRoute roles={["citizen"]}><CitizenTrackGrievance /></ProtectedRoute>}
      />
      <Route
        path="/citizen/notifications"
        element={<ProtectedRoute roles={["citizen"]}><CitizenNotifications /></ProtectedRoute>}
      />
      <Route
        path="/citizen/profile"
        element={<ProtectedRoute roles={["citizen"]}><CitizenProfile /></ProtectedRoute>}
      />

      <Route path="/admin/login" element={<AdminLogin />} />
      <Route path="/admin/verify-otp" element={<AdminOtpVerification />} />
      <Route
        path="/admin/dashboard"
        element={
          <ProtectedRoute roles={ADMIN_PORTAL_ROLES} loginPath={ADMIN_LOGIN_PATH}>
            <AdminDashboard />
          </ProtectedRoute>
        }
      />

      <Route path="/manager/login" element={<ManagerLogin />} />
      <Route path="/officer/login" element={<OfficerLogin />} />
      <Route
        path="/officer/dashboard"
        element={
          <ProtectedRoute roles={OFFICER_PORTAL_ROLES} loginPath={OFFICER_LOGIN_PATH}>
            <OfficerDashboard />
          </ProtectedRoute>
        }
      />
      <Route
        path="/manager/dashboard"
        element={
          <ProtectedRoute roles={MANAGER_PORTAL_ROLES} loginPath={MANAGER_LOGIN_PATH}>
            <ManagerDashboard />
          </ProtectedRoute>
        }
      />
      <Route
        path="/manager/grievances"
        element={
          <ProtectedRoute roles={MANAGER_PORTAL_ROLES} loginPath={MANAGER_LOGIN_PATH}>
            <ManagerGrievances />
          </ProtectedRoute>
        }
      />
      <Route
        path="/manager/grievances/:id"
        element={
          <ProtectedRoute roles={MANAGER_PORTAL_ROLES} loginPath={MANAGER_LOGIN_PATH}>
            <ManagerGrievanceDetail />
          </ProtectedRoute>
        }
      />
      <Route
        path="/manager/progress"
        element={
          <ProtectedRoute roles={MANAGER_PORTAL_ROLES} loginPath={MANAGER_LOGIN_PATH}>
            <ManagerProgressMonitoring />
          </ProtectedRoute>
        }
      />
      <Route
        path="/manager/officers"
        element={
          <ProtectedRoute roles={MANAGER_PORTAL_ROLES} loginPath={MANAGER_LOGIN_PATH}>
            <ManagerOfficers />
          </ProtectedRoute>
        }
      />
      <Route
        path="/manager/escalations"
        element={
          <ProtectedRoute roles={MANAGER_PORTAL_ROLES} loginPath={MANAGER_LOGIN_PATH}>
            <ManagerEscalations />
          </ProtectedRoute>
        }
      />
      <Route
        path="/manager/reports"
        element={
          <ProtectedRoute roles={MANAGER_PORTAL_ROLES} loginPath={MANAGER_LOGIN_PATH}>
            <ManagerReports />
          </ProtectedRoute>
        }
      />

      {/* Public pages (no sign-in needed). */}
      <Route path="/register" element={<CitizenRegister />} />
      <Route path="/forgot-password" element={<ForgotPassword />} />
      <Route path="/reset-password/:token" element={<ResetPassword />} />
      <Route path="/staff-reset-password/:token" element={<ResetPassword staffMode />} />
      <Route path="/about" element={<AboutUs />} />
      <Route path="/services" element={<Services />} />
      <Route path="/policies" element={<Policies />} />
      <Route path="/contact" element={<ContactUs />} />
      <Route path="/announcements" element={<PublicAnnouncements />} />
      <Route path="*" element={<ComingSoon title="Page Not Found" />} />
    </Routes>
    </Suspense>
  );
}
