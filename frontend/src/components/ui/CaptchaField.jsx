import { useCallback, useEffect, useRef, useState } from "react";
import { RefreshCw } from "lucide-react";
import { authService } from "../../services/authService";

const TURNSTILE_SITE_KEY = import.meta.env.VITE_TURNSTILE_SITE_KEY;

// One request at a time. In development React runs every effect twice on purpose (StrictMode); both
// runs share this single request, so the page asks the server for ONE CAPTCHA, not two.
let pendingRequest = null;
function requestCaptcha() {
  if (!pendingRequest) {
    pendingRequest = authService.captcha().finally(() => {
      pendingRequest = null;
    });
  }
  return pendingRequest;
}

let turnstileScriptPromise = null;
function loadTurnstile() {
  if (window.turnstile) return Promise.resolve(window.turnstile);
  if (!turnstileScriptPromise) {
    turnstileScriptPromise = new Promise((resolve, reject) => {
      const script = document.createElement("script");
      script.src = "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit";
      script.async = true;
      script.defer = true;
      script.onload = () => window.turnstile ? resolve(window.turnstile) : reject(new Error("Turnstile did not load."));
      script.onerror = () => reject(new Error("Turnstile could not be loaded."));
      document.head.appendChild(script);
    }).catch((error) => {
      turnstileScriptPromise = null;
      throw error;
    });
  }
  return turnstileScriptPromise;
}

// In production, a configured Turnstile key is required. The local image challenge remains
// available for development only.
export function useCaptcha() {
  const [captcha, setCaptcha] = useState(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);
  const latestRequest = useRef(0);

  const refresh = useCallback(async () => {
    const thisRequest = (latestRequest.current += 1);
    if (TURNSTILE_SITE_KEY) {
      setCaptcha({ id: "turnstile", image: null, nonce: thisRequest });
      setLoadError(false);
      setLoading(false);
      return;
    }
    if (import.meta.env.PROD) {
      setCaptcha(null);
      setLoadError(true);
      setLoading(false);
      return;
    }

    setLoading(true);
    setLoadError(false);
    setCaptcha(null);
    try {
      const data = await requestCaptcha();
      if (thisRequest === latestRequest.current) setCaptcha({ id: data.id, image: data.image });
    } catch {
      if (thisRequest === latestRequest.current) setLoadError(true);
    } finally {
      if (thisRequest === latestRequest.current) setLoading(false);
    }
  }, []);

  useEffect(() => {
    refresh();
  }, [refresh]);

  return { captcha, loading, loadError, refresh };
}

export default function CaptchaField({ captcha, loading, loadError, onRefresh, inputId, value, onChange, error, readOnly, inputRef }) {
  const errorId = error ? `${inputId}-error` : undefined;
  if (captcha?.id === "turnstile") {
    return (
      <TurnstileField
        key={captcha.nonce}
        inputId={inputId}
        errorId={errorId}
        error={error}
        value={value}
        onChange={onChange}
        inputRef={inputRef}
      />
    );
  }

  return (
    <div className={`captcha ${error ? "field--invalid" : ""}`}>
      <div className="captcha__row">
        <div className="captcha__image" aria-live="polite">
          {captcha ? (
            <img src={captcha.image} alt="CAPTCHA image. Type the characters shown." width="150" height="56" />
          ) : (
            <span className="captcha__placeholder">{loading ? "Loading…" : "Unavailable"}</span>
          )}
        </div>
        <button
          type="button"
          className="captcha__refresh"
          onClick={onRefresh}
          disabled={loading}
          aria-label="Get a new CAPTCHA"
          title="Get a new CAPTCHA"
        >
          <RefreshCw size={22} aria-hidden="true" className={loading ? "captcha__spin" : undefined} />
        </button>
        <div className="captcha__answer">
          <label className="visually-hidden" htmlFor={inputId}>Enter CAPTCHA</label>
          <input
            id={inputId}
            ref={inputRef}
            name="captchaAnswer"
            className="field__input"
            type="text"
            autoComplete="off"
            autoCapitalize="characters"
            spellCheck={false}
            maxLength={8}
            placeholder="Enter CAPTCHA"
            value={value}
            onChange={onChange}
            readOnly={readOnly}
            aria-required="true"
            aria-invalid={error ? "true" : undefined}
            aria-describedby={errorId}
          />
        </div>
      </div>
      {loadError && (
        <p className="field__error" role="alert">
          {import.meta.env.PROD && !TURNSTILE_SITE_KEY
            ? "Secure verification is not configured. Please contact support."
            : "The CAPTCHA could not be loaded. Use the refresh button to try again."}
        </p>
      )}
      {error && <p className="field__error" id={errorId}>{error}</p>}
    </div>
  );
}

function TurnstileField({ inputId, errorId, error, value, onChange, inputRef }) {
  const containerRef = useRef(null);
  const onChangeRef = useRef(onChange);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);
  onChangeRef.current = onChange;

  useEffect(() => {
    let active = true;
    let widgetId;
    loadTurnstile().then((turnstile) => {
      if (!active || !containerRef.current) return;
      widgetId = turnstile.render(containerRef.current, {
        sitekey: TURNSTILE_SITE_KEY,
        callback: (token) => onChangeRef.current({ target: { name: "captchaAnswer", value: token } }),
        "expired-callback": () => onChangeRef.current({ target: { name: "captchaAnswer", value: "" } }),
        "error-callback": () => {
          setLoadError(true);
          onChangeRef.current({ target: { name: "captchaAnswer", value: "" } });
        },
        "refresh-expired": "auto",
      });
      setLoading(false);
    }).catch(() => {
      if (active) {
        setLoadError(true);
        setLoading(false);
      }
    });
    return () => {
      active = false;
      if (widgetId && window.turnstile) window.turnstile.remove(widgetId);
    };
  }, []);

  return (
    <div className={`captcha ${error ? "field--invalid" : ""}`}>
      <div className="captcha__row captcha__row--turnstile">
        <div
          className="captcha__image captcha__image--turnstile"
          id={inputId}
          ref={(node) => {
            containerRef.current = node;
            if (inputRef) inputRef.current = node;
          }}
          tabIndex={0}
          role="group"
          aria-label="Secure human verification"
          aria-invalid={error ? "true" : undefined}
          aria-describedby={errorId}
          aria-live="polite"
        >
          {loading && <span className="captcha__placeholder">Loading secure verification…</span>}
          {loadError && <span className="captcha__placeholder">Secure verification unavailable.</span>}
          {!loading && !loadError && value && <span className="visually-hidden">Verification completed.</span>}
        </div>
      </div>
      {loadError && (
        <p className="field__error" role="alert">
          Secure verification could not be loaded. Check your connection or contact support.
        </p>
      )}
      {!value && !loading && !loadError && (
        <p className="field__error" role="status">Complete the secure verification.</p>
      )}
      {error && <p className="field__error" id={errorId}>{error}</p>}
    </div>
  );
}
