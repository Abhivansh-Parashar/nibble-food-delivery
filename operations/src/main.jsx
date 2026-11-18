import React, { useEffect, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import axios from "axios";
import { io } from "socket.io-client";
import L from "leaflet";
import "leaflet/dist/leaflet.css";
import "./styles.css";

const apiUrl = import.meta.env.VITE_API_URL || "http://localhost:5000/api";
const socketUrl = import.meta.env.VITE_SOCKET_URL || apiUrl.replace(/\/api\/?$/, "");
const api = axios.create({
  baseURL: apiUrl,
  withCredentials: true,
  headers: { "X-App-Role": "operations" }
});
const errorText = (error) => error.response?.data?.message
  || (error.response ? `Request failed (${error.response.status}). Please try again.` : "Cannot reach Nibble. Check that the API is running on port 5000.");
const money = (value) => `₹${Math.round(value || 0).toLocaleString("en-IN")}`;
const ownerStatuses = ["placed", "accepted", "preparing", "ready_for_pickup"];
const nextStatus = { placed: "accepted", accepted: "preparing", preparing: "ready_for_pickup" };
const riderStatuses = { ready_for_pickup: "picked_up", picked_up: "out_for_delivery", out_for_delivery: "delivered" };
const ownerStatusOptions = ["accepted", "preparing", "ready_for_pickup", "rejected"];
const allowedOwnerStatusOptions = {
  placed: ["accepted", "preparing", "ready_for_pickup", "rejected"],
  accepted: ["preparing", "ready_for_pickup"],
  preparing: ["ready_for_pickup"]
};

function DeliveryMap({ order, courier }) {
  const mapRef = React.useRef(null);
  const containerRef = React.useRef(null);
  const [tracking, setTracking] = useState(null);
  useEffect(() => {
    api.get(`/orders/${order._id}/tracking`).then(({ data }) => setTracking(data.tracking)).catch(() => setTracking(null));
  }, [order._id, order.status]);
  useEffect(() => {
    if (!containerRef.current || mapRef.current || !tracking?.route?.coordinates?.length) return undefined;
    const map = L.map(containerRef.current, { scrollWheelZoom: false }).setView([20, 0], 2);
    L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", { maxZoom: 19, attribution: "&copy; OpenStreetMap contributors" }).addTo(map);
    const points = tracking.route.coordinates.map(([lng, lat]) => [lat, lng]);
    L.polyline(points, { color: "#ff5b1f", weight: 5 }).addTo(map);
    L.marker(points[0]).addTo(map).bindPopup("Restaurant");
    L.marker(points[points.length - 1]).addTo(map).bindPopup("Customer");
    if (courier?.length === 2) L.marker([courier[1], courier[0]]).addTo(map).bindPopup("You");
    map.fitBounds(L.latLngBounds(points), { padding: [24, 24] });
    mapRef.current = map;
    setTimeout(() => map.invalidateSize(), 100);
    return () => { map.remove(); mapRef.current = null; };
  }, [tracking, courier]);
  return tracking?.route?.coordinates?.length ? <div className="driver-map" ref={containerRef} aria-label="Delivery route map" /> : <div className="driver-map-empty">Map will appear when pickup and delivery locations are available.</div>;
}

function Auth({ onUser }) {
  const [role, setRole] = useState("restaurant");
  const [mode, setMode] = useState("login");
  const [form, setForm] = useState({ name: "", email: "", password: "", phone: "" });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const googleButton = useRef(null);
  const roleRef = useRef(role);
  const onUserRef = useRef(onUser);
  roleRef.current = role;
  onUserRef.current = onUser;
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
            setError("Google sign-in is temporarily unavailable.");
          }
        }
      })
      .finally(() => {
        if (!cancelled) setGoogleConfigLoading(false);
      });
    return () => { cancelled = true; };
  }, []);
  useEffect(() => {
    if (!googleClientId) return undefined;
    const renderGoogle = () => {
      if (!window.google || !googleButton.current) return false;
      googleButton.current.replaceChildren();
      window.google.accounts.id.initialize({
        client_id: googleClientId,
        callback: async ({ credential }) => {
          setBusy(true);
          setError("");
          try {
            const { data } = await api.post("/auth/google", { credential, role: roleRef.current });
            onUserRef.current(data.user);
          } catch (e) { setError(errorText(e)); } finally { setBusy(false); }
        }
      });
      window.google.accounts.id.renderButton(googleButton.current, { theme: "outline", size: "large", width: 420 });
      return true;
    };
    if (renderGoogle()) return undefined;
    const timer = window.setInterval(() => { if (renderGoogle()) window.clearInterval(timer); }, 250);
    return () => window.clearInterval(timer);
  }, [googleClientId]);
  const submit = async (event) => {
    event.preventDefault(); setBusy(true); setError("");
    try {
      const payload = mode === "login"
        ? { email: form.email, password: form.password, role }
        : { ...form, phone: form.phone.trim() || undefined, role };
      const { data } = await api.post(`/auth/${mode === "login" ? "login" : "register"}`, payload);
      onUser(data.user);
    } catch (e) { setError(errorText(e)); } finally { setBusy(false); }
  };
  return <main className="auth-page">
    <section className="auth-card">
      <div className="brand"><span>n</span> nibble <small>DRIVER</small></div>
      <p className="eyebrow">ONE CONTROL ROOM · TWO ROLES</p>
      <h1>Run your kitchen.<br /><em>Move every order.</em></h1>
      <p className="muted">Choose what you are to open the right workspace.</p>
      <div className="role-picker">
        {[["restaurant", "▦", "Restaurant owner", "Manage menu & orders"], ["partner", "⌁", "Delivery partner", "Pick up & deliver"], ["admin", "◎", "Administrator", "Review platform activity"]].map(([value, icon, label, description]) => <button key={value} className={role === value ? "selected" : ""} onClick={() => { setRole(value); if (value === "admin") setMode("login"); }}><b>{icon}</b><span>{label}</span><small>{description}</small></button>)}
      </div>
      {role === "admin" ? <p className="admin-login-label">ADMIN ACCESS · SIGN IN ONLY</p> : <div className="auth-tabs"><button className={mode === "login" ? "active" : ""} onClick={() => setMode("login")}>Sign in</button><button className={mode === "register" ? "active" : ""} onClick={() => setMode("register")}>Create account</button></div>}
      <form onSubmit={submit}>
        {mode === "register" && <input required placeholder="Full name" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />}
        <input required type="email" placeholder="Work email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} />
        {mode === "register" && <input required type="tel" inputMode="tel" minLength="10" maxLength="20" placeholder="Phone number" value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} />}
        <input required minLength="8" type="password" placeholder="Password (8+ characters)" value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} />
        {error && <div className="error">{error}</div>}
        <button className="primary" disabled={busy}>{busy ? "Opening workspace..." : mode === "login" ? "Open workspace →" : "Create workspace →"}</button>
      </form>
      {role !== "admin" && <div className="google-login" aria-busy={busy || googleConfigLoading}>
        <span>or continue with</span>
        <div ref={googleButton}>
          <button type="button" className="google-fallback" disabled={busy} onClick={() => setError(
            googleConfigLoading
              ? "Google sign-in is still loading. Please try again."
              : googleClientId
                ? "Google sign-in could not load. Check your connection and try again."
                : "Google sign-in is temporarily unavailable."
          )}>
            <span className="google-mark" aria-hidden="true">G</span>
            Continue with Google
          </button>
        </div>
      </div>}
    </section>
  </main>;
}

function Shell({ user, onLogout, children }) {
  const roleLabel = { restaurant: "Restaurant owner", partner: "Delivery partner", admin: "Administrator" }[user.role];
  return <div className="app"><header><div className="brand"><span>n</span> nibble <small>WORKSPACE</small></div><div className="user-chip"><i>{user.name?.[0]}</i><div><b>{user.name}</b><small>{roleLabel}</small></div><button onClick={onLogout}>Sign out</button></div></header>{children}</div>;
}

function Stat({ label, value, note }) { return <div className="stat"><small>{label}</small><strong>{value}</strong>{note && <span>{note}</span>}</div>; }

function MenuEditor({ menu, onSaved, onMessage }) {
  const empty = { name: "", description: "", price: "", category: "", image: "", isVeg: true, isAvailable: true };
  const [form, setForm] = useState(empty);
  const [editing, setEditing] = useState(null);
  const [saving, setSaving] = useState(false);
  const setField = (key, value) => setForm((current) => ({ ...current, [key]: value }));
  const chooseImage = (event) => {
    const file = event.target.files?.[0];
    if (!file) return;
    if (!file.type.startsWith("image/") || file.size > 1000000) {
      onMessage("Choose an image smaller than 1 MB.");
      return;
    }
    const reader = new FileReader();
    reader.onload = () => setField("image", reader.result);
    reader.readAsDataURL(file);
  };
  const edit = (item) => { setEditing(item._id); setForm({ ...item, price: item.price.toString() }); window.scrollTo({ top: 0, behavior: "smooth" }); };
  const submit = async (event) => {
    event.preventDefault(); setSaving(true);
    try {
      const payload = { ...form, price: Number(form.price) };
      if (editing) await api.patch(`/restaurants/manage/menu/${editing}`, payload);
      else await api.post("/restaurants/manage/menu", payload);
      setForm(empty); setEditing(null); await onSaved(); onMessage(editing ? "Menu item updated." : "Menu item added.");
    } catch (error) { onMessage(errorText(error)); } finally { setSaving(false); }
  };
  const remove = async (id) => {
    if (!window.confirm("Delete this menu item permanently?")) return;
    try { await api.delete(`/restaurants/manage/menu/${id}`); await onSaved(); onMessage("Menu item deleted."); } catch (error) { onMessage(errorText(error)); }
  };
  return <div className="menu-manager">
    <form className="panel menu-form" onSubmit={submit}>
      <div className="panel-head"><div><h3>{editing ? "Edit menu item" : "Add a new dish"}</h3><small>Give customers the details they need to order confidently.</small></div>{editing && <button type="button" className="text-button" onClick={() => { setEditing(null); setForm(empty); }}>Cancel edit</button>}</div>
      <div className="menu-form-grid">
        <label>Dish name<input required value={form.name} onChange={(e) => setField("name", e.target.value)} placeholder="e.g. Butter Chicken" /></label>
        <label>Category<input required value={form.category} onChange={(e) => setField("category", e.target.value)} placeholder="e.g. Main Course" /></label>
        <label>Price (₹)<input required min="0" step="1" type="number" value={form.price} onChange={(e) => setField("price", e.target.value)} placeholder="299" /></label>
        <label>Dish image<input type="url" value={form.image?.startsWith("data:") ? "" : form.image} onChange={(e) => setField("image", e.target.value)} placeholder="Paste image URL (optional)" /></label>
      </div>
      <label>Description<textarea value={form.description || ""} onChange={(e) => setField("description", e.target.value)} placeholder="Ingredients, portion size, spice level..." /></label>
      <div className="form-actions"><label className="file-button">Choose image file<input type="file" accept="image/*" onChange={chooseImage} /></label>{form.image && <img className="image-preview" src={form.image} alt="Dish preview" />}<label className="check"><input type="checkbox" checked={form.isVeg} onChange={(e) => setField("isVeg", e.target.checked)} /> Vegetarian</label><label className="check"><input type="checkbox" checked={form.isAvailable} onChange={(e) => setField("isAvailable", e.target.checked)} /> Available to order</label><button className="primary small" disabled={saving}>{saving ? "Saving..." : editing ? "Save item" : "Add item"}</button></div>
    </form>
    <div className="panel"><div className="panel-head"><h3>Your menu <small>{menu.length} items</small></h3><button onClick={onSaved}>↻ Refresh</button></div>{menu.map((item) => <div className="menu-row rich-menu-row" key={item._id}>{item.image ? <img src={item.image} alt="" /> : <span className="menu-placeholder">🍽</span>}<span className={item.isVeg ? "veg" : "nonveg"}>●</span><div><b>{item.name}</b><small>{item.category} · {money(item.price)} · {item.isAvailable ? "Visible" : "Hidden"}</small></div><button className="outline" onClick={() => edit(item)}>Edit</button><button className="danger-button" onClick={() => remove(item._id)}>Delete</button></div>)}{!menu.length && <Empty text="Your menu is empty. Add your first dish above." />}</div>
  </div>;
}

function OwnerAccount({ user, onSaved, onMessage }) {
  const [form, setForm] = useState({ name: user.name || "", phone: user.phone || "" });
  const [saving, setSaving] = useState(false);
  const submit = async (event) => {
    event.preventDefault();
    setSaving(true);
    try {
      const { data } = await api.patch("/auth/me", { name: form.name, ...(form.phone ? { phone: form.phone } : {}) });
      onSaved(data.user);
      onMessage("Account details saved.");
    } catch (error) {
      onMessage(errorText(error));
    } finally {
      setSaving(false);
    }
  };
  return <form className="panel profile-form" onSubmit={submit}>
    <div className="panel-head"><div><p className="eyebrow">ACCOUNT MANAGEMENT</p><h3>Owner profile</h3></div><button className="primary small" disabled={saving}>{saving ? "Saving..." : "Save details"}</button></div>
    <label>Full name<input required minLength="2" value={form.name} onChange={(event) => setForm({ ...form, name: event.target.value })} /></label>
    <label>Email address<input value={user.email} disabled /></label>
    <label>Phone number<input required type="tel" inputMode="tel" minLength="10" maxLength="20" value={form.phone} onChange={(event) => setForm({ ...form, phone: event.target.value })} /></label>
    <p className="muted">Your email is used for sign-in and cannot be changed here.</p>
  </form>;
}

function OwnerApp({ user, onUser }) {
  const [tab, setTab] = useState("overview");
  const [restaurant, setRestaurant] = useState(null);
  const [menu, setMenu] = useState([]);
  const [orders, setOrders] = useState([]);
  const [analytics, setAnalytics] = useState(null);
  const [message, setMessage] = useState("");
  const load = async () => {
    try {
      const [r, m, o, a] = await Promise.all([api.get("/restaurants/manage"), api.get("/restaurants/manage/menu"), api.get("/orders"), api.get("/restaurants/manage/analytics")]);
      setRestaurant(r.data.restaurant); setMenu(m.data.menu); setOrders(o.data.orders); setAnalytics(a.data);
    } catch (e) { setMessage(errorText(e)); }
  };
  useEffect(() => { load(); }, []);
  useEffect(() => {
    if (!restaurant?._id) return undefined;
    const socket = io(socketUrl, {
      withCredentials: true,
      auth: { appRole: "operations" }
    });
    socket.on("connect", () => {
      socket.emit("restaurant:join", restaurant._id);
    });
    socket.on("order:created", () => {
      load();
      setMessage("New order received!");
    });
    socket.on("order:status", () => load());
    socket.on("order:assigned", () => load());
    return () => socket.disconnect();
  }, [restaurant?._id]);
  const updateOrder = async (id, status) => { try { await api.patch(`/orders/${id}/status`, { status }); await load(); setMessage("Order status updated."); } catch (e) { setMessage(errorText(e)); } };
  const saveRestaurant = async (event) => {
    event.preventDefault();
    const data = Object.fromEntries(new FormData(event.currentTarget));
    try {
      const r = await api.patch("/restaurants/manage", {
        ...data,
        location: { type: "Point", coordinates: [Number(data.longitude), Number(data.latitude)] },
        isOpen: data.isOpen === "on",
        prepTimeMins: Number(data.prepTimeMins),
        deliveryFee: Number(data.deliveryFee),
        cuisines: data.cuisines.split(",").map((x) => x.trim()).filter(Boolean)
      });
      setRestaurant(r.data.restaurant);
      setMessage("Restaurant profile saved");
    } catch (e) { setMessage(errorText(e)); }
  };
  const toggleMenu = async (item) => { try { await api.patch(`/restaurants/manage/menu/${item._id}`, { isAvailable: !item.isAvailable }); await load(); } catch (e) { setMessage(errorText(e)); } };
  const liveOrders = orders.filter((o) => !["delivered", "cancelled", "rejected"].includes(o.status));
  return <div className="workspace">
    <aside><p className="side-label">WORKSPACE</p>{[["overview", "◈", "Overview"], ["orders", "◷", "Orders"], ["menu", "◇", "Menu"], ["restaurant", "⌂", "Restaurant"], ["account", "◎", "Account"]].map(([id, icon, label]) => <button key={id} className={tab === id ? "current" : ""} onClick={() => setTab(id)}><b>{icon}</b>{label}{id === "orders" && liveOrders.length > 0 && <i>{liveOrders.length}</i>}</button>)}</aside>
    <section className="content"><div className="page-title"><div><p className="eyebrow">GOOD MORNING, {restaurant?.name?.toUpperCase() || "OWNER"}</p><h2>{tab === "overview" ? "Your restaurant, at a glance." : tab[0].toUpperCase() + tab.slice(1)}</h2></div><span className={restaurant?.isOpen ? "open-pill" : "closed-pill"}>{restaurant?.isOpen ? "● Open now" : "● Closed"}</span></div>
      {message && <div className="notice">{message}<button onClick={() => setMessage("")}>×</button></div>}
      {tab === "overview" && <><div className="stats"><Stat label="30-DAY REVENUE" value={money(analytics?.summary?.revenue)} note="Across all orders" /><Stat label="TOTAL ORDERS" value={analytics?.summary?.orders || 0} note="Last 30 days" /><Stat label="AVG. ORDER VALUE" value={money(analytics?.summary?.averageOrder)} note="Per successful order" /><Stat label="LIVE ORDERS" value={liveOrders.length} note="Needs attention now" /></div><div className="grid-two"><div className="panel"><div className="panel-head"><h3>Orders needing attention</h3><button onClick={() => setTab("orders")}>View all →</button></div>{liveOrders.slice(0, 5).map((o) => <OwnerOrderRow key={o._id} order={o} onStatusChange={updateOrder} />)}{!liveOrders.length && <Empty text="No live orders. You’re all caught up." />}</div><div className="panel accent-panel"><p className="eyebrow">THIS MONTH</p><h3>Keep the momentum.</h3><div className="big-number">{money(analytics?.summary?.revenue)}</div><p className="muted">Revenue from the last 30 days. Fast prep and accurate menus keep customers coming back.</p></div></div></>}
      {tab === "orders" && <div className="panel"><div className="panel-head"><h3>Order queue <small>{orders.length} total</small></h3><button onClick={load}>↻ Refresh</button></div>{orders.map((o) => <OwnerOrderRow key={o._id} order={o} onStatusChange={updateOrder} />)}{!orders.length && <Empty text="Orders will appear here as customers check out." />}</div>}
      {tab === "menu" && <MenuEditor menu={menu} onSaved={load} onMessage={setMessage} />}
      {tab === "restaurant" && restaurant && <form className="panel profile-form" onSubmit={saveRestaurant}><div className="panel-head"><h3>Restaurant profile</h3><button className="primary small">Save changes</button></div><label>Name<input name="name" defaultValue={restaurant.name} required /></label><label>Address<input name="address" defaultValue={restaurant.address} required /></label><label>Cover image URL<input name="coverImage" defaultValue={restaurant.coverImage} placeholder="https://..." /></label>{restaurant.coverImage && <img className="cover-preview" src={restaurant.coverImage} alt="Restaurant cover preview" />}<label>Description<textarea name="description" defaultValue={restaurant.description} /></label><label>Cuisines <small>comma separated</small><input name="cuisines" defaultValue={restaurant.cuisines?.join(", ")} /></label><div className="form-grid"><label>Longitude<input name="longitude" type="number" min="-180" max="180" step="any" defaultValue={restaurant.location?.coordinates?.[0] ?? 0} required /></label><label>Latitude<input name="latitude" type="number" min="-90" max="90" step="any" defaultValue={restaurant.location?.coordinates?.[1] ?? 0} required /></label></div><div className="form-grid"><label>Prep time (mins)<input name="prepTimeMins" type="number" defaultValue={restaurant.prepTimeMins} /></label><label>Delivery fee<input name="deliveryFee" type="number" defaultValue={restaurant.deliveryFee} /></label></div><label className="check"><input name="isOpen" type="checkbox" defaultChecked={restaurant.isOpen} /> Accepting orders</label></form>}
      {tab === "account" && <OwnerAccount user={user} onSaved={onUser} onMessage={setMessage} />}
    </section>
  </div>;
}

function OwnerOrderRow({ order, onStatusChange }) {
  const allowed = allowedOwnerStatusOptions[order.status] || [];
  return <div className="order-row"><div className="order-id"><b>#{order.orderNumber}</b><small>{new Date(order.createdAt).toLocaleString()} · {order.items?.length || 0} items</small></div><div><span className={`status ${order.status}`}>{order.status.replaceAll("_", " ")}</span><small>{order.address?.line1 || "Customer delivery"}</small>{order.customerId?.phone && <a className="customer-phone" href={`tel:${order.customerId.phone}`}>Call customer · {order.customerId.phone}</a>}</div><strong>{money(order.amountBreakup?.grandTotal)}</strong>{allowed.length > 0 && <select className="status-select" aria-label={`Change status for order ${order.orderNumber}`} value="" onChange={(event) => event.target.value && onStatusChange(order._id, event.target.value)}><option value="">Change status</option>{ownerStatusOptions.map((status) => <option value={status} key={status} disabled={!allowed.includes(status)}>{status.replaceAll("_", " ")}</option>)}</select>}</div>;
}

function OrderRow({ order, action, actionLabel }) { return <div className="order-row"><div className="order-id"><b>#{order.orderNumber}</b><small>{new Date(order.createdAt).toLocaleString()} · {order.items?.length || 0} items</small></div><div><span className={`status ${order.status}`}>{order.status.replaceAll("_", " ")}</span><small>{order.restaurantId?.name || order.address?.line1 || "Delivery order"}</small></div><strong>{money(order.amountBreakup?.grandTotal)}</strong>{action && <button className="outline" onClick={action}>{actionLabel}</button>}</div>; }
function Empty({ text }) { return <div className="empty"><b>✓</b><p>{text}</p></div>; }

function DriverOrderCard({ order, onAdvance, onCheckpoint, courier }) {
  const [open, setOpen] = useState(false);
  const [note, setNote] = useState("");
  const [deliveryCode, setDeliveryCode] = useState("");
  const next = riderStatuses[order.status];
  const pickup = order.restaurantId?.location?.coordinates;
  const drop = order.address?.coords?.coordinates;
  const routeUrl = pickup && drop ? `https://www.openstreetmap.org/directions?engine=fossgis_osrm_car&route=${pickup[1]}%2C${pickup[0]}%3B${drop[1]}%2C${drop[0]}` : null;
  return <div className="driver-order-card"><div className="driver-delivery-layout"><div><DeliveryMap order={order} courier={courier} /></div><div className="driver-delivery-details"><span className={`status ${order.status}`}>{order.status.replaceAll("_", " ")}</span><h4>#{order.orderNumber}</h4><h3>{order.customerId?.name || "Customer"}</h3><p>{order.address?.line1}, {order.address?.city}</p>{order.customerId?.phone && <a href={`tel:${order.customerId.phone}`}>Call customer · {order.customerId.phone}</a>}<p className="muted">{order.items?.length || 0} items · {money(order.amountBreakup?.deliveryFee)} delivery fee</p>{next === "delivered" && <label className="delivery-code-input">Customer code<input inputMode="numeric" maxLength="4" value={deliveryCode} onChange={(e) => setDeliveryCode(e.target.value.replace(/\D/g, "").slice(0, 4))} placeholder="4-digit code" /></label>}<div className="driver-order-actions">{next && <button className="primary small" disabled={next === "delivered" && deliveryCode.length !== 4} onClick={() => onAdvance(deliveryCode)}>{next === "delivered" ? "Verify & mark delivered" : `Mark ${next.replaceAll("_", " ")}`}</button>}<button className="outline" onClick={() => setOpen(!open)}>{open ? "Hide checklist" : "Pickup checklist"}</button></div></div></div>{open && <div className="checkpoint-box"><button onClick={() => onCheckpoint(order._id, "arrived_pickup", note)}>Arrived at restaurant</button><button onClick={() => onCheckpoint(order._id, "picked_up", note)}>Confirm pickup</button><button onClick={() => onCheckpoint(order._id, "arrived_customer", note)}>Arrived at customer</button><input value={note} onChange={(e) => setNote(e.target.value)} placeholder="Add a delay or delivery note" /><button className="danger-button" onClick={() => onCheckpoint(order._id, "failed_delivery", note)}>Report failed delivery</button></div>}</div>;
}

function SupportPanel({ onMessage }) {
  const [form, setForm] = useState({ category: "order", message: "" });
  const submit = async (event) => { event.preventDefault(); try { await api.post("/support", form); setForm({ category: "order", message: "" }); onMessage("Support ticket submitted."); } catch (e) { onMessage(errorText(e)); } };
  return <form className="panel support-panel" onSubmit={submit}><p className="eyebrow">HELP CENTER</p><h3>How can we help?</h3><p className="muted">Report order, payment, safety, or account issues to operations.</p><select value={form.category} onChange={(e) => setForm({ ...form, category: e.target.value })}><option value="order">Order or delivery</option><option value="payment">Payment</option><option value="safety">Safety</option><option value="account">Account</option><option value="other">Other</option></select><textarea required minLength="5" value={form.message} onChange={(e) => setForm({ ...form, message: e.target.value })} placeholder="Describe what happened..." /><button className="primary small">Submit ticket</button></form>;
}

function DriverProfile({ profile, onSaved, onMessage }) {
  const [form, setForm] = useState(profile || {});
  useEffect(() => setForm(profile || {}), [profile]);
  const set = (key, value) => setForm((current) => ({ ...current, [key]: value }));
  const file = (key) => (event) => {
    const selected = event.target.files?.[0];
    if (!selected || selected.size > 1000000) return onMessage("Files must be smaller than 1 MB.");
    const reader = new FileReader(); reader.onload = () => set(key.replace("partnerProfile.", ""), reader.result); reader.readAsDataURL(selected);
  };
  const save = async (event) => { event.preventDefault(); try { await api.patch("/partners/profile", { partnerProfile: form }); await onSaved(); onMessage("Profile saved."); } catch (e) { onMessage(errorText(e)); } };
  return <form className="panel driver-form" onSubmit={save}><div className="panel-head"><div><p className="eyebrow">DRIVER PROFILE</p><h3>Profile & emergency contact</h3></div><button className="primary small">Save profile</button></div><div className="driver-profile-grid"><label>UPI ID<input value={form.upiId || ""} onChange={(e) => set("upiId", e.target.value)} placeholder="name@upi" /></label><label>Emergency contact<input value={form.emergencyContactName || ""} onChange={(e) => set("emergencyContactName", e.target.value)} /></label><label>Emergency phone<input value={form.emergencyContactPhone || ""} onChange={(e) => set("emergencyContactPhone", e.target.value)} /></label></div><div className="document-grid">{[["photo", "Profile photo", "image/*"], ["identityDocument", "Identity document", "image/*,.pdf"]].map(([key, label, accept]) => <label className="document-upload" key={key}>{label}<input type="file" accept={accept} onChange={file(`partnerProfile.${key}`)} /><span>{form[key] ? "Uploaded" : "Choose file"}</span></label>)}</div><div className="verification-note">Verification status: <b>{profile?.verificationStatus || "pending"}</b>. Documents are optional in free mode and can be reviewed manually later.</div></form>;
}

function PartnerApp({ user }) {
  const [tab, setTab] = useState("home");
  const [data, setData] = useState({ active: [], available: [], history: [], earnings: {}, performance: {}, profile: {}, location: null });
  const [message, setMessage] = useState("");
  const loadRequest = useRef(0);
  const load = async () => { const requestId = ++loadRequest.current; try { const { data: result } = await api.get("/partners/work"); if (requestId !== loadRequest.current) return; setData(result); result.notifications?.filter((item) => !item.readAt).slice(0, 3).forEach((item) => { if ("Notification" in window && window.Notification.permission === "granted") new window.Notification(item.title, { body: item.message }); }); } catch (e) { if (requestId === loadRequest.current) setMessage(errorText(e)); } };
  useEffect(() => { load(); }, []);
  useEffect(() => {
    const socket = io(socketUrl, {
      withCredentials: true,
      auth: { appRole: "operations" }
    });
    socket.on("connect", () => {
      if (user?._id) socket.emit("partner:join", user._id);
    });
    socket.on("order:available", () => {
      load();
      setMessage("New delivery request available!");
    });
    socket.on("order:assigned", () => {
      load();
      setMessage("Delivery assigned to you!");
    });
    socket.on("order:status", () => load());
    return () => socket.disconnect();
  }, [user?._id]);
  const shift = async (action) => { try { await api.post("/partners/shift", { action }); await load(); setMessage(action === "end" ? "Shift ended safely." : `You are now ${action === "pause" ? "paused" : "online"}.`); } catch (e) { setMessage(errorText(e)); } };
  const claim = async (id) => { try { await api.post(`/partners/orders/${id}/claim`); await load(); setMessage("Delivery accepted."); } catch (e) { setMessage(errorText(e)); } };
  const reject = async (id) => { try { await api.post(`/partners/orders/${id}/reject`); await load(); setMessage("Request declined."); } catch (e) { setMessage(errorText(e)); } };
  const advance = async (order, deliveryCode) => {
    const status = riderStatuses[order.status];
    if (status === "delivered" && !deliveryCode) return;
    try {
      await api.patch(`/orders/${order._id}/status`, { status, ...(deliveryCode ? { deliveryCode } : {}) });
      setData((current) => ({
        ...current,
        active: current.active.map((item) => item._id === order._id ? { ...item, status } : item)
          .filter((item) => status !== "delivered" || item._id !== order._id),
        history: status === "delivered"
          ? [{ ...order, status }, ...current.history.filter((item) => item._id !== order._id)]
          : current.history
      }));
      await load();
      setMessage(status === "delivered" ? "Delivery verified and completed." : "Order status updated.");
    } catch (e) { setMessage(errorText(e)); }
  };
  const checkpoint = async (id, checkpointName, note) => { try { await api.patch(`/partners/orders/${id}/checkpoint`, { checkpoint: checkpointName, note }); await load(); setMessage("Delivery checkpoint saved."); } catch (e) { setMessage(errorText(e)); } };
  const enableNotifications = async () => { if ("Notification" in window) await window.Notification.requestPermission(); setMessage("Notification permission updated."); };
  const shareLocation = () => navigator.geolocation?.getCurrentPosition(async ({ coords }) => { try { await api.post("/partners/location", { lat: coords.latitude, lng: coords.longitude, isAvailable: true }); await load(); setMessage("Live location updated."); } catch (e) { setMessage(errorText(e)); } }, () => setMessage("Location permission is needed for live delivery updates."));
  const online = data.profile?.status === "online";
  useEffect(() => {
    if (!online || !navigator.geolocation) return undefined;
    const watch = navigator.geolocation.watchPosition(async ({ coords }) => {
      try { await api.post("/partners/location", { lat: coords.latitude, lng: coords.longitude, isAvailable: true }); } catch { /* queue refresh reports auth/API errors */ }
    }, () => {}, { enableHighAccuracy: true, maximumAge: 10000 });
    return () => navigator.geolocation.clearWatch(watch);
  }, [online]);
  return <div className="workspace driver-workspace"><aside><p className="side-label">NIBBLE DRIVER</p>{[["home", "⌂", "Today"], ["orders", "◷", "My deliveries"], ["earnings", "₹", "Earnings"], ["profile", "◎", "Profile"], ["support", "?", "Support"]].map(([id, icon, label]) => <button key={id} className={tab === id ? "current" : ""} onClick={() => setTab(id)}><b>{icon}</b>{label}</button>)}<div className="safety-card"><b>Stay connected</b><p>Enable browser alerts for new requests.</p><button onClick={enableNotifications}>Enable notifications</button><button className="sos" onClick={() => setMessage("If you are in immediate danger, call local emergency services first.")}>SOS guidance</button></div></aside><section className="content"><div className="page-title"><div><p className="eyebrow">DRIVER CONTROL CENTER</p><h2>{tab === "home" ? "Your shift, at a glance." : tab[0].toUpperCase() + tab.slice(1)}</h2></div><div className="shift-actions"><button className={online ? "online-toggle online" : "online-toggle"} onClick={() => shift(online ? "end" : "start")}><i />{online ? "End shift" : "Go online"}</button>{online && <button className="outline" onClick={() => shift("pause")}>Pause</button>}</div></div>{message && <div className="notice">{message}<button onClick={() => setMessage("")}>×</button></div>}{tab === "profile" && <DriverProfile profile={data.profile} onSaved={load} onMessage={setMessage} />}{tab !== "profile" && <><div className="driver-hero"><div><p className="eyebrow">OPERATIONAL STATUS</p><h3>{online ? "You’re live. Let’s move." : "You’re offline."}</h3><p className="muted">{online ? "New delivery requests will appear here. Share your location when you start moving." : "Go online when you’re ready. You won’t receive requests while offline."}</p></div><button className="primary" onClick={shareLocation}>⌖ Share live location</button></div><div className="stats"><Stat label="COMPLETED DELIVERIES" value={data.earnings?.deliveries || 0} note="Lifetime" /><Stat label="EARNINGS" value={money(data.earnings?.total)} note="Delivery fees" /><Stat label="ACCEPTANCE RATE" value={`${data.performance?.accepted ? Math.round((data.performance.delivered / data.performance.accepted) * 100) : 0}%`} note="Based on delivery history" /><Stat label="ACTIVE ORDERS" value={data.active?.length || 0} note="In progress" /></div>{tab === "home" && <div className="driver-columns"><div className="panel"><div className="panel-head"><h3>Available requests <small>{data.available?.length || 0}</small></h3><button onClick={load}>↻ Refresh</button></div>{data.available?.map((o) => <div className="request-card" key={o._id}><div><span className="priority">NEW REQUEST</span><h4>#{o.orderNumber}</h4><b>{o.restaurantId?.name}</b><p>Pickup: {o.restaurantId?.address}</p><small>Estimated payout {money(o.amountBreakup?.deliveryFee)} · Priority standard</small></div><div className="request-actions"><button className="outline" onClick={() => reject(o._id)}>Decline</button><button className="primary small" onClick={() => claim(o._id)}>Accept delivery</button></div></div>)}{!data.available?.length && <Empty text="No requests yet. Stay online for new delivery opportunities." />}</div>  <div className="panel"><div className="panel-head"><h3>Active deliveries</h3><button onClick={load}>↻</button></div>{data.active?.map((o) => <DriverOrderCard key={o._id} order={o} onAdvance={(code) => advance(o, code)} onCheckpoint={checkpoint} courier={data.location?.coords?.coordinates} />)}{!data.active?.length && <Empty text="Accept a request to see your delivery checklist." />}</div></div>  }  {tab === "orders" && <div className="panel"><div className="panel-head"><h3>Completed and past deliveries</h3><button onClick={load}>↻ Refresh</button></div>{data.history?.map((o) => <OrderRow key={o._id} order={o} />)}{!data.history?.length && <Empty text="Your completed delivery history will appear here." />}</div>}{tab === "support" && <SupportPanel onMessage={setMessage} />}{tab === "earnings" && <div className="grid-two"><div className="panel"><h3>Settlement overview</h3><div className="big-number">{money(data.earnings?.total)}</div><p className="muted">Lifetime delivery earnings. Bank settlement details are in your profile.</p></div><div className="panel"><h3>Performance</h3><p className="muted">Completed: {data.performance?.delivered || 0}<br />Accepted: {data.performance?.accepted || 0}<br />Distance tracked: {Math.round((data.performance?.distance || 0) / 1000)} km</p></div></div>}</>}</section></div>;
}

function AdminApp() {
  const [tab, setTab] = useState("overview");
  const [data, setData] = useState({ summary: {}, users: [], restaurants: [], orders: [] });
  const [message, setMessage] = useState("");
  const load = async () => {
    try {
      const { data: result } = await api.get("/admin/overview");
      setData(result);
    } catch (error) {
      setMessage(errorText(error));
    }
  };
  useEffect(() => { load(); }, []);
  const verifyPartner = async (partnerId, status) => {
    try {
      await api.patch(`/admin/partners/${partnerId}/verification`, { status });
      await load();
      setMessage(status === "verified" ? "Delivery partner approved." : "Delivery partner rejected.");
    } catch (error) {
      setMessage(errorText(error));
    }
  };
  const summary = data.summary || {};
  const pendingPartners = data.users.filter((item) => item.role === "partner" && item.partnerProfile?.verificationStatus === "pending");
  return <div className="workspace admin-workspace">
    <aside><p className="side-label">ADMIN WORKSPACE</p>{[["overview", "◈", "Overview"], ["accounts", "◎", "Accounts"], ["restaurants", "⌂", "Restaurants"], ["orders", "◷", "Orders"]].map(([id, icon, label]) => <button key={id} className={tab === id ? "current" : ""} onClick={() => setTab(id)}><b>{icon}</b>{label}{id === "accounts" && pendingPartners.length > 0 && <i>{pendingPartners.length}</i>}</button>)}</aside>
    <section className="content">
      <div className="page-title"><div><p className="eyebrow">NIBBLE ADMINISTRATION</p><h2>{tab === "overview" ? "Platform activity, at a glance." : tab[0].toUpperCase() + tab.slice(1)}</h2></div><button className="outline" onClick={load}>↻ Refresh</button></div>
      {message && <div className="notice">{message}<button onClick={() => setMessage("")}>×</button></div>}
      {tab === "overview" && <>
        <div className="stats">
          <Stat label="CUSTOMERS" value={summary.customers || 0} />
          <Stat label="RESTAURANTS" value={summary.restaurants || 0} />
          <Stat label="DELIVERY PARTNERS" value={summary.partners || 0} note={`${summary.pendingPartners || 0} awaiting review`} />
          <Stat label="TOTAL ORDERS" value={summary.orders || 0} note={`${summary.activeOrders || 0} active`} />
        </div>
        <div className="panel"><div className="panel-head"><h3>Partner verification queue</h3><button onClick={() => setTab("accounts")}>View accounts →</button></div>
          {pendingPartners.map((partner) => <div className="admin-data-row" key={partner._id}><div><b>{partner.name}</b><small>{partner.email}</small></div><span className="status placed">pending review</span><div className="admin-actions"><button className="primary small" onClick={() => verifyPartner(partner._id, "verified")}>Approve</button><button className="danger-button" onClick={() => verifyPartner(partner._id, "rejected")}>Reject</button></div></div>)}
          {!pendingPartners.length && <Empty text="No delivery partners are waiting for review." />}
        </div>
      </>}
      {tab === "accounts" && <div className="panel"><div className="panel-head"><h3>Accounts <small>{data.users.length} shown</small></h3></div>
        {data.users.map((account) => <div className="admin-data-row" key={account._id}><div><b>{account.name}</b><small>{account.email}{account.phone ? ` · ${account.phone}` : ""}</small></div><span className="admin-role">{account.role === "restaurant" ? "Restaurant owner" : account.role}</span>{account.role === "partner" ? <><span className={`status ${account.partnerProfile?.verificationStatus === "verified" ? "delivered" : account.partnerProfile?.verificationStatus === "rejected" ? "cancelled" : "placed"}`}>{account.partnerProfile?.verificationStatus || "pending"}</span>{account.partnerProfile?.verificationStatus === "pending" && <div className="admin-actions"><button className="primary small" onClick={() => verifyPartner(account._id, "verified")}>Approve</button><button className="danger-button" onClick={() => verifyPartner(account._id, "rejected")}>Reject</button></div>}</> : <span className={`status ${account.isActive ? "delivered" : "cancelled"}`}>{account.isActive ? "active" : "disabled"}</span>}</div>)}
        {!data.users.length && <Empty text="No accounts found." />}
      </div>}
      {tab === "restaurants" && <div className="panel"><div className="panel-head"><h3>Restaurants <small>{data.restaurants.length} shown</small></h3></div>
        {data.restaurants.map((restaurant) => <div className="admin-data-row" key={restaurant._id}><div><b>{restaurant.name}</b><small>{restaurant.address} · Owner: {restaurant.ownerId?.name || "Unknown"} ({restaurant.ownerId?.email || "no email"})</small></div><span className={`status ${restaurant.isOpen ? "delivered" : "cancelled"}`}>{restaurant.isOpen ? "open" : "closed"}</span></div>)}
        {!data.restaurants.length && <Empty text="No restaurants found." />}
      </div>}
      {tab === "orders" && <div className="panel"><div className="panel-head"><h3>Recent orders <small>{data.orders.length} shown</small></h3></div>
        {data.orders.map((order) => <div className="admin-data-row" key={order._id}><div><b>#{order.orderNumber}</b><small>{order.restaurantId?.name || "Restaurant"} · Customer: {order.customerId?.name || "Unknown"} · Partner: {order.partnerId?.name || "Unassigned"}</small></div><span className={`status ${order.status}`}>{order.status.replaceAll("_", " ")}</span><small>{order.paymentMode.toUpperCase()} · {order.paymentStatus}</small><strong>{money(order.amountBreakup?.grandTotal)}</strong></div>)}
        {!data.orders.length && <Empty text="Orders will appear here as customers check out." />}
      </div>}
    </section>
  </div>;
}

function RequiredPhone({ onSaved }) {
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
      setError(errorText(requestError));
    } finally {
      setBusy(false);
    }
  };
  return <div className="phone-required-overlay">
    <section className="phone-required-dialog" role="dialog" aria-modal="true" aria-labelledby="operations-phone-title">
      <p className="eyebrow">ONE QUICK STEP</p>
      <h2 id="operations-phone-title">Add a phone number</h2>
      <p className="muted">Keep your restaurant or delivery account reachable for order coordination.</p>
      <form onSubmit={submit}>
        <input type="tel" inputMode="tel" required minLength="10" maxLength="20" value={phone} onChange={(event) => setPhone(event.target.value)} placeholder="Phone number" autoComplete="tel" />
        {error && <div className="error" role="alert">{error}</div>}
        <button className="primary" disabled={busy}>{busy ? "Saving..." : "Save phone number"}</button>
      </form>
    </section>
  </div>;
}

function App() {
  const [user, setUser] = useState(null);
  const [checking, setChecking] = useState(true);
  useEffect(() => {
    api.get("/auth/me")
      .then(({ data }) => {
        if (["restaurant", "partner", "admin"].includes(data.user.role)) setUser(data.user);
        else api.post("/auth/logout").catch(() => {});
      })
      .catch(() => {})
      .finally(() => setChecking(false));
  }, []);
  const logout = async () => { await api.post("/auth/logout"); setUser(null); };
  if (checking) return <div className="loading">Loading operations control room…</div>;
  if (!user) return <Auth onUser={setUser} />;
  return <>
    <Shell user={user} onLogout={logout}>{user.role === "restaurant" ? <OwnerApp user={user} onUser={setUser} /> : user.role === "admin" ? <AdminApp /> : <PartnerApp user={user} />}</Shell>
    {user.role !== "admin" && !user.phone?.trim() && <RequiredPhone onSaved={setUser} />}
  </>;
}
createRoot(document.getElementById("root")).render(<App />);
