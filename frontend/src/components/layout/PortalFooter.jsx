import { Link } from "react-router-dom";
import { Phone } from "lucide-react";
import { PORTAL_INFO } from "../../config/portalInfo";

const FOOTER_LINKS = [
  { to: "/about", label: "About Us" },
  { to: "/services", label: "Services" },
  { to: "/policies", label: "Policies" },
  { to: "/contact", label: "Contact Us" },
];

export default function PortalFooter() {
  return (
    <footer className="portal-footer">
      <div className="container">
        <ul className="portal-footer__links">
          {FOOTER_LINKS.map((link) => (
            <li key={link.label}>
              <Link to={link.to}>{link.label}</Link>
            </li>
          ))}
        </ul>
        {PORTAL_INFO.helpline && (
          <p className="portal-footer__helpline">
            <Phone size={14} aria-hidden="true" /> Helpline: <a href={`tel:${PORTAL_INFO.helpline}`}>{PORTAL_INFO.helpline}</a>
          </p>
        )}
        <p className="portal-footer__legal">© {new Date().getFullYear()} Grievance Redressal Portal.</p>
      </div>
    </footer>
  );
}
