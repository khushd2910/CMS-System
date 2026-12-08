import { Navigate, Route, Routes } from "react-router-dom";
import CitizenLogin from "./pages/CitizenLogin";
import CitizenRegister from "./pages/CitizenRegister";
import ForgotPassword from "./pages/ForgotPassword";
import ResetPassword from "./pages/ResetPassword";
import AdminLogin from "./pages/AdminLogin";
import AdminDashboard from "./pages/AdminDashboard";
import AdminOtpVerification from "./pages/AdminOtpVerification";
import ManagerLogin from "./pages/ManagerLogin";
import VerifyEmail from "./pages/VerifyEmail";
import VerifyEmailChange from "./pages/VerifyEmailChange";
import ManagerDashboard from "./pages/ManagerDashboard";
import ManagerGrievances from "./pages/manager/ManagerGrievances";
import ManagerGrievanceDetail from "./pages/manager/ManagerGrievanceDetail";
import ManagerProgressMonitoring from "./pages/manager/ManagerProgressMonitoring";
import ManagerOfficers from "./pages/manager/ManagerOfficers";
import ManagerReports from "./pages/manager/ManagerReports";
import ManagerEscalations from "./pages/manager/ManagerEscalations";
import CitizenDashboard from "./pages/CitizenDashboard";
import CitizenGrievanceHistory from "./pages/citizen/CitizenGrievanceHistory";
import CitizenGrievanceDetail from "./pages/citizen/CitizenGrievanceDetail";
import NewGrievancePersonalDetails from "./pages/citizen/NewGrievancePersonalDetails";
import NewGrievanceCategoryDepartment from "./pages/citizen/NewGrievanceCategoryDepartment";
import NewGrievanceLocationDetails from "./pages/citizen/NewGrievanceLocationDetails";
import NewGrievanceDescriptionMedia from "./pages/citizen/NewGrievanceDescriptionMedia";
import NewGrievanceReviewSubmit from "./pages/citizen/NewGrievanceReviewSubmit";
import CitizenNotifications from "./pages/citizen/CitizenNotifications";
import CitizenProfile from "./pages/citizen/CitizenProfile";
import CitizenTrackGrievance from "./pages/citizen/CitizenTrackGrievance";
import PublicTrack from "./pages/public/PublicTrack";
import ComingSoon from "./pages/ComingSoon";
import Home from "./pages/public/Home";
import AboutUs from "./pages/public/AboutUs";
import Services from "./pages/public/Services";
import Policies from "./pages/public/Policies";
import ContactUs from "./pages/public/ContactUs";
import PublicAnnouncements from "./pages/public/PublicAnnouncements";
import ProtectedRoute from "./components/ProtectedRoute";
import { useAuth } from "./context/AuthContext";
import { ADMIN_LOGIN_PATH, ADMIN_PORTAL_ROLES, MANAGER_LOGIN_PATH, MANAGER_PORTAL_ROLES } from "./config/auth.config";

export default function App() {
  const { status } = useAuth();

  // Wait for the saved-token check so a signed-in person never sees a flash of the login form.
  if (status === "checking") return <p className="page-status" role="status">Loading…</p>;

  return (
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
  );
}
