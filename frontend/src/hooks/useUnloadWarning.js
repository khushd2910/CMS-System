import { useEffect } from "react";

// Asks the browser to confirm before the page is reloaded or closed while `active` is true.
// Used in the grievance form while evidence files are waiting: files are kept in page memory only (never written
// to disk), so a reload would silently lose them.
export function useUnloadWarning(active) {
  useEffect(() => {
    if (!active) return undefined;
    const handler = (event) => {
      event.preventDefault();
      event.returnValue = ""; // required by some browsers to show the prompt
    };
    window.addEventListener("beforeunload", handler);
    return () => window.removeEventListener("beforeunload", handler);
  }, [active]);
}
