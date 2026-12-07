import PortalHeader from "./PortalHeader";
import NavBar from "./NavBar";
import PortalFooter from "./PortalFooter";

// The shared page frame used by every page: header, navigation bar,
// the page content, and the footer.
export default function PortalLayout({ title, children }) {
  return (
    <div className="portal">
      <title>{`${title} | Grievance Redressal Portal`}</title>
      <a className="skip-link" href="#main-content">
        Skip to main content
      </a>
      <PortalHeader />
      <NavBar />
      <main id="main-content" className="portal__main" tabIndex={-1}>
        <div className="container">{children}</div>
      </main>
      <PortalFooter />
    </div>
  );
}
