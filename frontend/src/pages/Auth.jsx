import { useCallback, useEffect, useRef, useState } from "react";
import { useDispatch } from "react-redux";
import { useLocation, useNavigate } from "react-router-dom";
import { api, getErrorMessage } from "../api";
import { setUser } from "../store";

export default function Auth() {
  const dispatch = useDispatch();
  const navigate = useNavigate();
  const location = useLocation();
  const [mode, setMode] = useState("login");
  const [form, setForm] = useState({ name: "", email: "", password: "" });
  const [busy, setBusy] = useState(false);
  const [errorMessage, setErrorMessage] = useState("");
  const googleButton = useRef(null);
  const busyRef = useRef(false);
  const [googleClientId, setGoogleClientId] = useState("");
  const [googleConfigLoading, setGoogleConfigLoading] = useState(true);

  useEffect(() => {
    let cancelled = false;
    api.get("/auth/google/config")
      .then(({ data }) => {
        if (!cancelled) setGoogleClientId(data.clientId || import.meta.env.VITE_GOOGLE_CLIENT_ID || "");
      })
      .catch(() => {
        if (!cancelled) {
          setGoogleClientId(import.meta.env.VITE_GOOGLE_CLIENT_ID || "");
          if (!import.meta.env.VITE_GOOGLE_CLIENT_ID) {
            setErrorMessage("Google sign-in is temporarily unavailable.");
          }
        }
      })
      .finally(() => {
        if (!cancelled) setGoogleConfigLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, []);

  const completeSignIn = useCallback((user) => {
    dispatch(setUser(user));
    navigate(new URLSearchParams(location.search).get("next") || "/");
  }, [dispatch, location.search, navigate]);

  const signInWithGoogle = useCallback(async (credential) => {
    if (busyRef.current) return;
    if (!credential) {
      setErrorMessage("Google sign-in did not return a credential. Please try again.");
      return;
    }

    busyRef.current = true;
    setBusy(true);
    setErrorMessage("");
    try {
      const { data } = await api.post("/auth/google", { credential, role: "customer" });
      completeSignIn(data.user);
    } catch (error) {
      setErrorMessage(getErrorMessage(error));
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  }, [completeSignIn]);

  useEffect(() => {
    if (!googleClientId) return undefined;

    let disposed = false;
    let timer;
    const renderGoogleButton = () => {
      if (disposed || !window.google?.accounts?.id || !googleButton.current) return false;
      googleButton.current.replaceChildren();
      window.google.accounts.id.initialize({
        client_id: googleClientId,
        callback: ({ credential }) => {
          void signInWithGoogle(credential);
        },
        error_callback: (error) => {
          if (error?.type === "popup_closed") {
            setErrorMessage("Google sign-in was cancelled. You can try again.");
          } else if (error?.type === "popup_failed_to_open") {
            setErrorMessage("Google sign-in could not open. Check your browser's pop-up settings and try again.");
          }
        }
      });
      window.google.accounts.id.renderButton(googleButton.current, {
        theme: "outline",
        size: "large",
        text: "continue_with",
        shape: "rectangular",
        width: Math.min(400, Math.max(120, googleButton.current.clientWidth))
      });
      return true;
    };

    if (!renderGoogleButton()) {
      timer = window.setInterval(() => {
        if (renderGoogleButton()) window.clearInterval(timer);
      }, 250);
    }

    return () => {
      disposed = true;
      window.clearInterval(timer);
    };
  }, [googleClientId, signInWithGoogle]);

  const submit = async (event) => {
    event.preventDefault();
    if (busyRef.current) return;
    busyRef.current = true;
    setBusy(true);
    setErrorMessage("");
    try {
      const payload = mode === "login"
        ? { email: form.email, password: form.password, role: "customer" }
        : { ...form, role: "customer" };
      const { data } = await api.post(`/auth/${mode}`, payload);
      completeSignIn(data.user);
    } catch (error) {
      setErrorMessage(getErrorMessage(error));
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  };

  const switchMode = () => {
    setErrorMessage("");
    setMode((current) => current === "login" ? "register" : "login");
  };

  return (
    <div className="auth-page">
      <div className="auth-art">
        <span className="eyebrow">WELCOME TO THE GOOD SIDE</span>
        <h1>Eat happy.<br /><em>Live louder.</em></h1>
        <p>One account for every craving, every late-night order and every little treat.</p>
        <div className="auth-art-food">🍟</div>
      </div>
      <div className="auth-card">
        <span className="eyebrow">{mode === "login" ? "WELCOME BACK" : "JOIN THE CLUB"}</span>
        <h2>{mode === "login" ? "Let’s get you fed." : "Your cravings called."}</h2>
        <p>{mode === "login" ? "Log in to pick up where you left off." : "Create an account and make every meal a little more fun."}</p>
        <form onSubmit={submit}>
          {mode === "register" && (
            <input
              placeholder="Your name"
              required
              disabled={busy}
              value={form.name}
              onChange={(event) => setForm({ ...form, name: event.target.value })}
            />
          )}
          <input
            type="email"
            placeholder="Email address"
            required
            disabled={busy}
            value={form.email}
            onChange={(event) => setForm({ ...form, email: event.target.value })}
          />
          <input
            type="password"
            placeholder="Password (8+ characters)"
            required
            minLength="8"
            disabled={busy}
            value={form.password}
            onChange={(event) => setForm({ ...form, password: event.target.value })}
          />
          <button className="primary-button" disabled={busy}>
            {busy ? "One sec..." : mode === "login" ? "Log me in →" : "Create my account →"}
          </button>
        </form>
        <div className="google-login" aria-busy={busy || googleConfigLoading}>
          <span>or continue with</span>
          <div ref={googleButton}>
            <button
              type="button"
              className="google-fallback"
              disabled={busy}
              onClick={() => setErrorMessage(
                googleConfigLoading
                  ? "Google sign-in is still loading. Please try again."
                  : googleClientId
                    ? "Google sign-in could not load. Check your connection and try again."
                    : "Google sign-in is temporarily unavailable."
              )}
            >
              <span className="google-mark" aria-hidden="true">G</span>
              Continue with Google
            </button>
          </div>
          {busy && <span className="auth-loading" role="status">Signing you in...</span>}
        </div>
        {errorMessage && <p className="auth-error" role="alert">{errorMessage}</p>}
        <button className="switch-auth" onClick={switchMode} disabled={busy}>
          {mode === "login" ? "New here? Create an account" : "Already have an account? Log in"}
        </button>
      </div>
    </div>
  );
}
