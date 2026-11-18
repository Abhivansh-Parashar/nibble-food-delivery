import { lazy, Suspense, useEffect, useState } from "react";
import { Navigate, Route, Routes, useLocation, useNavigate } from "react-router-dom";
import { useDispatch, useSelector } from "react-redux";
import { api, getErrorMessage } from "./api";
import { finishAuth, setCart, setUser } from "./store";
import Layout from "./components/Layout";
import Home from "./pages/Home";

const Restaurant = lazy(() => import("./pages/Restaurant"));
const Checkout = lazy(() => import("./pages/Checkout"));
const Orders = lazy(() => import("./pages/Orders"));
const TrackOrder = lazy(() => import("./pages/TrackOrder"));
const Auth = lazy(() => import("./pages/Auth"));
const Profile = lazy(() => import("./pages/Profile"));
const RestaurantDirectory = lazy(() => import("./pages/RestaurantDirectory"));
const Offers = lazy(() => import("./pages/Offers"));
const InfoPage = lazy(() => import("./pages/InfoPage"));

function Protected({ children }) {
  const user = useSelector((state) => state.auth.user);
  const location = useLocation();
  return user ? children : <Navigate to={`/auth?next=${encodeURIComponent(location.pathname)}`} replace />;
}

function RequiredPhoneDialog({ onSaved }) {
  const [phone, setPhone] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const submit = async (event) => {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      const { data } = await api.patch("/auth/me", { phone: phone.trim() });
      onSaved(data.user);
    } catch (requestError) {
      setError(getErrorMessage(requestError));
    } finally {
      setBusy(false);
    }
  };
  return <div className="required-phone-overlay">
    <section className="required-phone-dialog" role="dialog" aria-modal="true" aria-labelledby="required-phone-title">
      <span className="eyebrow">ONE QUICK STEP</span>
      <h2 id="required-phone-title">Add a phone number</h2>
      <p>Restaurants and your delivery partner need a number to coordinate your order.</p>
      <form onSubmit={submit}>
        <input type="tel" inputMode="tel" required minLength="10" maxLength="20" value={phone} onChange={(event) => setPhone(event.target.value)} placeholder="Phone number" autoComplete="tel" />
        {error && <p className="auth-error" role="alert">{error}</p>}
        <button className="primary-button" disabled={busy}>{busy ? "Saving..." : "Save phone number"}</button>
      </form>
    </section>
  </div>;
}

export default function App() {
  const dispatch = useDispatch();
  const navigate = useNavigate();
  const location = useLocation();
  const [toast, setToast] = useState("");
  const user = useSelector((state) => state.auth.user);

  useEffect(() => {
    Promise.all([
      api.get("/auth/me").then(({ data }) => dispatch(setUser(data.user))).catch(() => dispatch(finishAuth())),
      api.get("/cart").then(({ data }) => dispatch(setCart(data.cart))).catch(() => {})
    ]);
  }, [dispatch]);

  useEffect(() => {
    if (!toast) return undefined;
    const timer = setTimeout(() => setToast(""), 3000);
    return () => clearTimeout(timer);
  }, [toast]);

  const logout = async () => {
    await api.post("/auth/logout");
    dispatch(setUser(null));
    dispatch(setCart(null));
    navigate("/");
    setToast("You’re logged out. See you soon!");
  };

  if (useSelector((state) => state.auth.loading)) return <div className="splash"><div className="logo-mark">n</div><p>Loading your vibe...</p></div>;
  return (
    <>
      <Layout user={user} onLogout={logout}>
        <Suspense fallback={<div className="page-loading">Loading page...</div>}>
          <Routes location={location.state?.backgroundLocation || location}>
            <Route path="/" element={<Home onToast={setToast} />} />
            <Route path="/auth" element={<Auth />} />
            <Route path="/profile" element={<Protected><Profile onToast={setToast} /></Protected>} />
            <Route path="/favorites" element={<RestaurantDirectory mode="favorites" onToast={setToast} />} />
            <Route path="/restaurants" element={<RestaurantDirectory onToast={setToast} />} />
            <Route path="/offers" element={<Offers onToast={setToast} />} />
            <Route path="/privacy" element={<InfoPage kind="privacy" />} />
            <Route path="/terms" element={<InfoPage kind="terms" />} />
            <Route path="/contact" element={<InfoPage kind="contact" />} />
            <Route path="/feedback" element={<InfoPage kind="feedback" />} />
            <Route path="/restaurant/:id" element={<Restaurant onToast={setToast} />} />
            <Route path="/checkout" element={<Protected><Checkout onToast={setToast} /></Protected>} />
            <Route path="/orders" element={<Protected><Orders onToast={setToast} /></Protected>} />
            <Route path="/orders/:id" element={<Protected><TrackOrder onToast={setToast} /></Protected>} />
            <Route path="*" element={<Navigate to="/" replace />} />
          </Routes>
          {location.pathname === "/auth" && location.state?.backgroundLocation && <Routes>
            <Route path="/auth" element={<Auth />} />
          </Routes>}
        </Suspense>
      </Layout>
      {user && !user.phone?.trim() && <RequiredPhoneDialog onSaved={(updatedUser) => dispatch(setUser(updatedUser))} />}
      {toast && <div className="toast">{toast}</div>}
    </>
  );
}
