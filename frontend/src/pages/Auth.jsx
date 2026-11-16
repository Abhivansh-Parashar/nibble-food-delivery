import { useEffect, useRef, useState } from "react";
import { useDispatch } from "react-redux";
import { useLocation, useNavigate } from "react-router-dom";
import { api, getErrorMessage } from "../api";
import { setUser } from "../store";

export default function Auth({ onToast }) {
  const dispatch = useDispatch(); const navigate = useNavigate(); const location = useLocation();
  const [mode, setMode] = useState("login"); const [form, setForm] = useState({ name: "", email: "", password: "" }); const [busy, setBusy] = useState(false);
  const googleButton = useRef(null);
  useEffect(() => {
    if (!import.meta.env.VITE_GOOGLE_CLIENT_ID) return undefined;
    const renderGoogle = () => {
      if (!window.google || !googleButton.current) return false;
      googleButton.current.replaceChildren();
      window.google.accounts.id.initialize({
        client_id: import.meta.env.VITE_GOOGLE_CLIENT_ID,
        callback: async ({ credential }) => {
          setBusy(true);
          try {
            const { data } = await api.post("/auth/google", { credential, role: "customer" });
            dispatch(setUser(data.user));
            navigate(new URLSearchParams(location.search).get("next") || "/");
          } catch (error) { onToast(getErrorMessage(error)); } finally { setBusy(false); }
        }
      });
      window.google.accounts.id.renderButton(googleButton.current, { theme: "outline", size: "large", width: 360 });
      return true;
    };
    if (renderGoogle()) return undefined;
    const timer = window.setInterval(() => { if (renderGoogle()) window.clearInterval(timer); }, 250);
    return () => window.clearInterval(timer);
  }, [dispatch, location.search, navigate, onToast]);
  const submit = async (event) => { event.preventDefault(); setBusy(true); try { const { data } = await api.post(`/auth/${mode}`, mode === "login" ? { email: form.email, password: form.password, role: "customer" } : { ...form, role: "customer" }); dispatch(setUser(data.user)); navigate(new URLSearchParams(location.search).get("next") || "/"); } catch (error) { onToast(getErrorMessage(error)); } finally { setBusy(false); } };
  return <div className="auth-page"><div className="auth-art"><span className="eyebrow">WELCOME TO THE GOOD SIDE</span><h1>Eat happy.<br /><em>Live louder.</em></h1><p>One account for every craving, every late-night order and every little treat.</p><div className="auth-art-food">🍟</div></div><div className="auth-card"><span className="eyebrow">{mode === "login" ? "WELCOME BACK" : "JOIN THE CLUB"}</span><h2>{mode === "login" ? "Let’s get you fed." : "Your cravings called."}</h2><p>{mode === "login" ? "Log in to pick up where you left off." : "Create an account and make every meal a little more fun."}</p><form onSubmit={submit}>{mode === "register" && <input placeholder="Your name" required value={form.name} onChange={(event) => setForm({ ...form, name: event.target.value })} />}<input type="email" placeholder="Email address" required value={form.email} onChange={(event) => setForm({ ...form, email: event.target.value })} /><input type="password" placeholder="Password (8+ characters)" required minLength="8" value={form.password} onChange={(event) => setForm({ ...form, password: event.target.value })} /><button className="primary-button" disabled={busy}>{busy ? "One sec..." : mode === "login" ? "Log me in →" : "Create my account →"}</button></form>{import.meta.env.VITE_GOOGLE_CLIENT_ID && <div className="google-login"><span>or continue with Google</span><div ref={googleButton} /></div>}<button className="switch-auth" onClick={() => setMode(mode === "login" ? "register" : "login")}>{mode === "login" ? "New here? Create an account" : "Already have an account? Log in"}</button></div></div>;
}
