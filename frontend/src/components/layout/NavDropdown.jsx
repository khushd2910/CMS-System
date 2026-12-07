import { useCallback, useEffect, useId, useRef, useState } from "react";
import { Link, useLocation } from "react-router-dom";
import { ChevronDown } from "lucide-react";

// A small, accessible "menu button" used by the navbar for the "More" menu and
// the user (account) menu.
//
// What it does:
//   - the button has aria-haspopup="menu" and aria-expanded
//   - Esc closes it and puts focus back on the button
//   - clicking outside, or changing page (route), closes it
//   - Arrow Up/Down, Home and End move between the items; Tab closes it
//   - items are real links (<a>) or buttons, with role="menuitem"
//
// `items` is a list of objects:
//   { key, label, to, active, icon, className }   -> a link
//   { key, label, onSelect, icon, className }     -> a button (for example "Sign out")
export default function NavDropdown({
  buttonLabel,        // visible text, or any React node, shown inside the button
  ariaLabel,          // optional accessible name for the button
  menuLabel,          // accessible name for the menu itself
  items,
  header = null,      // optional non-interactive block shown at the top of the menu
  className = "",     // class for the wrapper (<div>)
  buttonClassName = "",
  align = "left",     // "left" or "right": which edge of the button the menu lines up with
  highlighted = false,// true when one of the items is the current page
  showChevron = true,
}) {
  const { pathname } = useLocation();
  const [open, setOpen] = useState(false);
  const wrapRef = useRef(null);
  const buttonRef = useRef(null);
  const menuRef = useRef(null);
  const focusOnOpen = useRef("first"); // which item to focus when the menu opens
  const menuId = useId();

  // Only items that are actually visible. Some "More" links are hidden by CSS
  // on wide screens, and a hidden element cannot receive focus.
  const getItems = () => [...(menuRef.current?.querySelectorAll('[role="menuitem"]') || [])]
    .filter((element) => element.getClientRects().length > 0);

  const close = useCallback((returnFocus = true) => {
    setOpen(false);
    if (returnFocus) buttonRef.current?.focus();
  }, []);

  // Close when the page (route) changes. Focus is left alone because the
  // person has just navigated somewhere.
  useEffect(() => { setOpen(false); }, [pathname]);

  // Close on a click or tap anywhere outside the dropdown.
  useEffect(() => {
    if (!open) return undefined;
    function handlePointerDown(event) {
      if (!wrapRef.current?.contains(event.target)) setOpen(false);
    }
    document.addEventListener("pointerdown", handlePointerDown);
    return () => document.removeEventListener("pointerdown", handlePointerDown);
  }, [open]);

  // When the menu opens, move focus onto an item so arrow keys work straight away.
  useEffect(() => {
    if (!open) return;
    const list = getItems();
    if (!list.length) return;
    (focusOnOpen.current === "last" ? list[list.length - 1] : list[0]).focus();
  }, [open]);

  function handleButtonKeyDown(event) {
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      focusOnOpen.current = event.key === "ArrowUp" ? "last" : "first";
      if (open) {
        const list = getItems();
        (event.key === "ArrowUp" ? list[list.length - 1] : list[0])?.focus();
      } else {
        setOpen(true);
      }
    }
  }

  function handleMenuKeyDown(event) {
    const list = getItems();
    const index = list.indexOf(document.activeElement);
    switch (event.key) {
      case "ArrowDown":
        event.preventDefault();
        list[(index + 1) % list.length]?.focus();
        break;
      case "ArrowUp":
        event.preventDefault();
        list[(index - 1 + list.length) % list.length]?.focus();
        break;
      case "Home":
        event.preventDefault();
        list[0]?.focus();
        break;
      case "End":
        event.preventDefault();
        list[list.length - 1]?.focus();
        break;
      default:
    }
  }

  // Esc and Tab are handled on the whole wrapper so they work from the button or any item.
  function handleWrapKeyDown(event) {
    if (!open) return;
    if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      close(true);
    } else if (event.key === "Tab") {
      // Let the browser move focus on naturally; just close the menu.
      setOpen(false);
    }
  }

  return (
    <div
      ref={wrapRef}
      className={`nav-dropdown${open ? " nav-dropdown--open" : ""} ${className}`.trim()}
      onKeyDown={handleWrapKeyDown}
    >
      <button
        ref={buttonRef}
        type="button"
        className={`nav-dropdown__button${highlighted ? " active" : ""} ${buttonClassName}`.trim()}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={open ? menuId : undefined}
        aria-label={ariaLabel}
        onClick={() => {
          focusOnOpen.current = "first";
          setOpen((current) => !current);
        }}
        onKeyDown={handleButtonKeyDown}
      >
        {buttonLabel}
        {showChevron && <ChevronDown size={16} className="nav-dropdown__chevron" aria-hidden="true" />}
      </button>

      {open && (
        <div
          id={menuId}
          ref={menuRef}
          role="menu"
          aria-label={menuLabel}
          className={`nav-dropdown__menu nav-dropdown__menu--${align}`}
          onKeyDown={handleMenuKeyDown}
        >
          {header}
          {items.map((item) => {
            const Icon = item.icon;
            const classes = `nav-dropdown__item${item.active ? " active" : ""}${item.className ? ` ${item.className}` : ""}`;
            const content = (
              <>
                {Icon && <Icon size={16} aria-hidden="true" />}
                <span>{item.label}</span>
              </>
            );
            return item.to ? (
              <Link
                key={item.key || item.to}
                to={item.to}
                role="menuitem"
                tabIndex={-1}
                className={classes}
                aria-current={item.active ? "page" : undefined}
                onClick={() => setOpen(false)}
              >
                {content}
              </Link>
            ) : (
              <button
                key={item.key || item.label}
                type="button"
                role="menuitem"
                tabIndex={-1}
                className={classes}
                onClick={() => {
                  setOpen(false);
                  item.onSelect?.();
                }}
              >
                {content}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
