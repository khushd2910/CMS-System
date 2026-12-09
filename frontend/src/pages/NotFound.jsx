import { Link } from "react-router-dom";
import PortalLayout from "../components/layout/PortalLayout";
import { useAuth } from "../context/AuthContext";
import { homePathForRole } from "../config/auth.config";

// Shown for any address that matches no route. (ComingSoon is kept for pages that really are "not built yet".)
export default function NotFound() {
  const { status, user } = useAuth();
  const signedIn = status === "authenticated" && Boolean(user?.role);
  const homePath = signedIn ? homePathForRole(user.role) : "/";

  return (
    <PortalLayout title="Page Not Found">
      <section className="card" aria-labelledby="not-found-heading">
        <h1 className="card__title" id="not-found-heading">Page not found</h1>
        <p className="card__subtitle">The page you are looking for does not exist or may have been moved.</p>
        <p>
          <Link className="link" to={homePath}>{signedIn ? "Go to your dashboard" : "Go to the home page"}</Link>
        </p>
      </section>
    </PortalLayout>
  );
}
