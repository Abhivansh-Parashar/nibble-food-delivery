import { useEffect, useRef, useState } from "react";
import { useDispatch, useSelector } from "react-redux";
import L from "leaflet";
import "leaflet/dist/leaflet.css";
import { api, getErrorMessage } from "../api";
import { setUser } from "../store";

const defaultCoordinates = [76.6592, 30.5165];
const createEmptyAddress = () => ({
  label: "",
  line1: "",
  city: "",
  postalCode: "",
  coords: { type: "Point", coordinates: [...defaultCoordinates] }
});

export default function Profile({ onToast }) {
  const user = useSelector((state) => state.auth.user);
  const dispatch = useDispatch();
  const [profile, setProfile] = useState({ name: user?.name || "", phone: user?.phone || "" });
  const [address, setAddress] = useState(createEmptyAddress);
  const [busy, setBusy] = useState(false);
  const [resolvingLocation, setResolvingLocation] = useState(false);
  const mapElement = useRef(null);
  const mapRef = useRef(null);
  const markerRef = useRef(null);

  useEffect(() => {
    setProfile({ name: user?.name || "", phone: user?.phone || "" });
  }, [user?.name, user?.phone]);

  useEffect(() => {
    if (!mapElement.current || mapRef.current) return undefined;
    const map = L.map(mapElement.current, { scrollWheelZoom: false }).setView(
      [defaultCoordinates[1], defaultCoordinates[0]],
      14
    );
    L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
      maxZoom: 19,
      attribution: "&copy; OpenStreetMap contributors"
    }).addTo(map);
    markerRef.current = L.marker([defaultCoordinates[1], defaultCoordinates[0]], { draggable: true }).addTo(map);
    const setCoordinates = (lat, lng) => {
      setAddress((current) => ({
        ...current,
        coords: { type: "Point", coordinates: [lng, lat] }
      }));
      resolveAddress(lat, lng);
    };
    map.on("click", (event) => {
      markerRef.current.setLatLng(event.latlng);
      setCoordinates(event.latlng.lat, event.latlng.lng);
    });
    markerRef.current.on("dragend", () => {
      const { lat, lng } = markerRef.current.getLatLng();
      setCoordinates(lat, lng);
    });
    mapRef.current = map;
    const resize = setTimeout(() => map.invalidateSize(), 100);
    return () => {
      clearTimeout(resize);
      map.remove();
      mapRef.current = null;
      markerRef.current = null;
    };
  }, []);

  const resolveAddress = async (lat, lng) => {
    setResolvingLocation(true);
    try {
      const response = await fetch(
        `https://nominatim.openstreetmap.org/reverse?format=jsonv2&lat=${lat}&lon=${lng}&zoom=18&addressdetails=1`,
        { headers: { "Accept-Language": "en" } }
      );
      if (!response.ok) throw new Error("Reverse geocoding failed");
      const result = await response.json();
      const details = result.address || {};
      const line1 = [
        details.house_number,
        details.road || details.neighbourhood || details.suburb
      ].filter(Boolean).join(" ");
      const city = details.city || details.town || details.village || details.county || "";
      setAddress((current) => ({
        ...current,
        line1: line1 || current.line1 || result.display_name?.slice(0, 160) || "",
        city: city || current.city,
        postalCode: details.postcode || current.postalCode
      }));
    } catch {
      onToast("Pin saved, but the address name could not be found. Please enter it manually.");
    } finally {
      setResolvingLocation(false);
    }
  };

  const useCurrentLocation = () => {
    if (!navigator.geolocation) {
      onToast("Location access is not available in this browser.");
      return;
    }
    navigator.geolocation.getCurrentPosition(
      ({ coords }) => {
        const coordinates = [coords.longitude, coords.latitude];
        setAddress((current) => ({ ...current, coords: { type: "Point", coordinates } }));
        mapRef.current?.setView([coords.latitude, coords.longitude], 16);
        markerRef.current?.setLatLng([coords.latitude, coords.longitude]);
        resolveAddress(coords.latitude, coords.longitude);
      },
      () => onToast("We could not access your location. Select a point on the map instead.")
    );
  };

  const saveProfile = async (event) => {
    event.preventDefault(); setBusy(true);
    try {
      const payload = { name: profile.name.trim() };
      if (profile.phone.trim()) payload.phone = profile.phone.trim();
      const { data } = await api.patch("/auth/me", payload);
      dispatch(setUser(data.user)); onToast("Profile updated.");
    }
    catch (error) { onToast(getErrorMessage(error)); } finally { setBusy(false); }
  };
  const addAddress = async (event) => {
    event.preventDefault(); setBusy(true);
    try {
      const { data } = await api.post("/auth/me/addresses", address);
      dispatch(setUser(data.user)); setAddress(createEmptyAddress());
      mapRef.current?.setView([defaultCoordinates[1], defaultCoordinates[0]], 14);
      markerRef.current?.setLatLng([defaultCoordinates[1], defaultCoordinates[0]]);
      onToast("Address saved.");
    }
    catch (error) { onToast(getErrorMessage(error)); } finally { setBusy(false); }
  };
  const initials = (user?.name || "Nibble User").split(/\s+/).map((part) => part[0]).join("").slice(0, 2).toUpperCase();
  const primaryAddress = user?.addresses?.[0];
  const removeAddress = async (id) => {
    try { const { data } = await api.delete(`/auth/me/addresses/${id}`); dispatch(setUser(data.user)); onToast("Address removed."); }
    catch (error) { onToast(getErrorMessage(error)); }
  };
  return <div className="profile-page">
    <span className="eyebrow">YOUR NIBBLE ACCOUNT</span><h1>Profile & <em>addresses.</em></h1>
    <section className="profile-summary">
      <div className="profile-avatar" aria-label={`${user?.name || "User"} profile image`}>{initials}</div>
      <div className="profile-summary-main"><h2>{user?.name || "Nibble User"}</h2><p>{user?.email}</p><span className="profile-member">Nibble member</span></div>
      <div className="profile-summary-details"><div><small>PHONE</small><b>{user?.phone || "Add your number"}</b></div><div><small>DEFAULT ADDRESS</small><b>{primaryAddress ? `${primaryAddress.label} · ${primaryAddress.city}` : "No address saved"}</b></div><div><small>SAVED ADDRESSES</small><b>{user?.addresses?.length || 0}</b></div></div>
    </section>
    <div className="profile-grid">
      <section className="checkout-card"><h2>Personal details</h2><form onSubmit={saveProfile}>
        <label>Name<input required value={profile.name} onChange={(e) => setProfile({ ...profile, name: e.target.value })} /></label>
        <label>Email<input disabled value={user?.email || ""} /></label>
        <label>Phone<input type="tel" inputMode="tel" required minLength="10" maxLength="20" value={profile.phone} onChange={(e) => setProfile({ ...profile, phone: e.target.value })} /></label>
        <button className="primary-button" disabled={busy}>Save profile</button>
      </form></section>
      <section className="checkout-card"><h2>Saved delivery addresses</h2>
        {user?.addresses?.map((item) => <div className="saved-address" key={item._id}><div><b>{item.label}</b><p>{item.line1}, {item.city} {item.postalCode}</p></div><button className="ghost-button danger" onClick={() => removeAddress(item._id)}>Remove</button></div>)}
        {!user?.addresses?.length && <p className="muted">No saved addresses yet.</p>}
        <h3>Add an address</h3>
        <div className="address-map-wrap">
          <div ref={mapElement} className="profile-map" role="application" aria-label="Choose delivery location on map" />
          <div className="map-help">{resolvingLocation ? "Finding the address for this pin..." : address.line1 && address.city ? "Location ready. Review the details below, then add this saved address." : "Click the map or drag the pin to choose the delivery point."}</div>
          <button type="button" className="ghost-button map-location-button" onClick={useCurrentLocation} disabled={resolvingLocation}>⌖ Use my current location</button>
        </div>
        <form onSubmit={addAddress} className="address-fields">
          <input required placeholder="Label (Home, Hostel...)" value={address.label} onChange={(e) => setAddress({ ...address, label: e.target.value })} />
          <input required placeholder="House / flat / hostel" value={address.line1} onChange={(e) => setAddress({ ...address, line1: e.target.value })} />
          <div><input required placeholder="City" value={address.city} onChange={(e) => setAddress({ ...address, city: e.target.value })} /><input placeholder="PIN code" value={address.postalCode} onChange={(e) => setAddress({ ...address, postalCode: e.target.value })} /></div>
          <button className="primary-button" disabled={busy || resolvingLocation}>{resolvingLocation ? "Finding address..." : "Add address"}</button>
        </form>
      </section>
    </div>
  </div>;
}
