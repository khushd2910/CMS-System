import StaffLoginPage from "../components/auth/StaffLoginPage";
import { OFFICER_HOME_PATH, SUPPORTS_OFFICER_ID_LOGIN } from "../config/auth.config";
import { validateManagerIdentifier } from "../utils/validators";

export default function OfficerLogin() {
  return (
    <StaffLoginPage
      config={{
        title: "Officer Login",
        role: "officer",
        loginAction: "officerLogin",
        homePath: OFFICER_HOME_PATH,
        pathPrefix: "/officer",
        identifierPlaceholder: SUPPORTS_OFFICER_ID_LOGIN ? "Registered Email / Officer ID" : "Registered Email",
        validateIdentifier: validateManagerIdentifier,
        invalidMessage: "Invalid email or password.",
        securityLines: [
          "This portal is for assigned officers only.",
          "Only grievances currently assigned to your officer record are visible.",
        ],
        centerHeading: false,
        centerSecurity: true,
      }}
    />
  );
}
