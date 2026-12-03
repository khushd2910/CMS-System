import { useEffect, useRef } from "react";

export default function FormErrorSummary({ errors }) {
  const ref = useRef(null);
  const messages = Object.values(errors || {}).filter(Boolean);
  useEffect(() => { if (messages.length) ref.current?.focus(); }, [messages.length]);
  if (!messages.length) return null;
  return (
    <div ref={ref} className="alert" role="alert" tabIndex={-1}>
      <strong>Please correct the following:</strong>
      <ul>{messages.map((message) => <li key={message}>{message}</li>)}</ul>
    </div>
  );
}
