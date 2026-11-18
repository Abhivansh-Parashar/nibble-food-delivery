import { Link, useLocation, useNavigate } from "react-router-dom";
import { useEffect, useState } from "react";
import { useSelector } from "react-redux";
import {
  getCoordinatesForCity,
  getCityName,
  getStoredLocation,
  saveDetectedLocation
} from "../location";

export default function Layout({ children, user, onLogout }) {
  const navigate = useNavigate();
  const routeLocation = useLocation();
  const [search, setSearch] = useState("");
  const [location, setLocation] = useState(getStoredLocation);
  const [locationOpen, setLocationOpen] = useState(() => !getStoredLocation());
  const [locationError, setLocationError] = useState("");
  const cart = useSelector((state) => state.cart.cart);
  const count = cart?.items?.reduce((sum, item) => sum + item.quantity, 0) || 0;
  useEffect(() => {
    if (!locationOpen || location) return undefined;
    detectLocation();
    return undefined;
  }, [locationOpen, location]);
  const detectLocation = (closeModal = false) => {
    setLocationError("");
    if (closeModal) setLocationOpen(false);
    if (!navigator.geolocation) {
      setLocationError("Location is not supported by this browser.");
      return;
    }
    navigator.geolocation.getCurrentPosition(async ({ coords }) => {
      try {
        const city = await getCityName(coords);
        saveDetectedLocation(city, coords);
        setLocation(city);
        setLocationOpen(false);
      } catch (error) {
        setLocationError(error.message || "We could not identify your city. Please enter it below.");
      }
    }, (error) => {
      setLocationError(error.code === 1
        ? "Location permission was denied. Please allow it in your browser settings."
        : "We could not read your location. Please try again or enter your city below.");
    }, { enableHighAccuracy: false, timeout: 10000, maximumAge: 300000 });
  };
  const saveLocation = async (event) => {
    event.preventDefault();
    const value = new FormData(event.currentTarget).get("location")?.toString().trim();
    if (!value) return;
    setLocationError("");
    try {
      const coordinates = await getCoordinatesForCity(value);
      saveDetectedLocation(value, { latitude: coordinates.lat, longitude: coordinates.lng });
      setLocation(value);
      setLocationOpen(false);
    } catch {
      setLocationError("We could not find that city. Please check the spelling and try again.");
    }
  };
  return (
    <div className="app-shell">
      <header className="nav">
        <Link to="/" className="brand"><span className="logo-mark">n</span><span>nibble<span className="brand-dot">.</span></span></Link>
        <button className="location-pill" onClick={() => setLocationOpen(true)}><span>⌖</span><span><small>DELIVERING TO</small>{location || "Choose your city"} ▾</span></button>
        <form className="nav-search" onSubmit={(event) => { event.preventDefault(); navigate(`/?q=${encodeURIComponent(search)}`); }}>
          <span>⌕</span><input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search for dishes, restaurants or cuisines..." aria-label="Search" />
        </form>
        <nav>
          {user ? <><Link to="/profile">Profile</Link><button className="nav-button" onClick={onLogout}>Log out</button></> : routeLocation.pathname !== "/auth" && <>
            <button className="nav-button" onClick={() => navigate("/auth", { state: { backgroundLocation: routeLocation, authMode: "login" } })}>Log in</button>
            <button className="nav-button signup-nav" onClick={() => navigate("/auth", { state: { backgroundLocation: routeLocation, authMode: "register" } })}>Sign up</button>
          </>}
          <Link to="/checkout" className="cart-button" aria-label="Open cart">🛒 {count > 0 && <i>{count}</i>}</Link>
        </nav>
      </header>
      <main>{children}</main>
      <footer>
        <div className="footer-inner">
          <div className="footer-brand-block"><div className="brand footer-brand"><span className="logo-mark">n</span> nibble<span className="brand-dot">.</span></div><p>Good food. Good mood. Delivered fresh from local kitchens.</p></div>
          <div className="footer-column"><b>Explore</b><Link to="/">Home</Link><Link to="/orders">Orders</Link><Link to="/profile">Profile</Link></div>
          <div className="footer-column"><b>Help</b><Link to="/contact">Contact support</Link><Link to="/feedback">Send feedback</Link><Link to="/checkout">Checkout</Link></div>
          <div className="footer-column"><b>Legal</b><Link to="/privacy">Privacy Policy</Link><Link to="/terms">Terms of Service</Link><span>© 2026 Nibble</span></div>
        </div>
      </footer>
      {locationOpen && <div className="location-overlay"><form className="location-modal" onSubmit={saveLocation}><button type="button" className="modal-close" onClick={() => setLocationOpen(false)}>×</button><span className="eyebrow">DELIVER TO</span><h2>Where should we bring your food?</h2><p>Allow location access to find restaurants near your city, or enter your city manually.</p><button type="button" className="detect-location" onClick={() => detectLocation(true)}>⌖ Use my current location</button>{locationError && <p className="location-error" role="alert">{locationError}</p>}<input name="location" placeholder="Enter your city" defaultValue={location} /><button className="primary-button" type="submit">Set city</button></form></div>}
    </div>
  );
}
