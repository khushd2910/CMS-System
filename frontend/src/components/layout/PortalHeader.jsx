import { Link } from "react-router-dom";
import PortalEmblem from "./PortalEmblem";

export default function PortalHeader() {
  return (
    <header className="portal-header">
      <div className="container portal-header__inner">
        <Link to="/" className="portal-header__brand" aria-label="Grievance Redressal Portal, home">
          <span className="portal-header__emblem">
            <PortalEmblem size={36} />
          </span>
          <span className="portal-header__title">Grievance Redressal Portal</span>
        </Link>
      </div>
    </header>
  );
}
