import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link, useParams, useSearchParams } from "react-router-dom";
import { useSelector } from "react-redux";
import { io } from "socket.io-client";
import { api, getErrorMessage, socketUrl } from "../api";
import MapPreview from "../components/MapPreview";
import LiveMap from "../components/LiveMap";
import QrPayment from "../components/QrPayment";
import { startRazorpayPayment } from "../payments";
import { formatDistance, formatEta, sliceRoute } from "../routeUtils";

const steps = ["placed", "accepted", "preparing", "ready_for_pickup", "picked_up", "out_for_delivery", "delivered"];
const labels = {
  placed: "Order placed", accepted: "Restaurant accepted", preparing: "Being prepared",
  ready_for_pickup: "Ready for pickup", picked_up: "Picked up", out_for_delivery: "On the way",
  delivered: "Delivered", cancelled: "Order cancelled", rejected: "Order rejected"
};
const rideStatuses = ["ready_for_pickup", "picked_up", "out_for_delivery", "delivered"];
const lineTotal = (item) => (item.unitPrice + (item.addOns ?? []).reduce((sum, addOn) => sum + addOn.price, 0)) * item.quantity;

const restaurantActions = {
  placed: [
    { label: "Accept order", status: "accepted", primary: true },
    { label: "Reject", status: "rejected", danger: true }
  ],
  accepted: [{ label: "Start preparing", status: "preparing", primary: true }],
  preparing: [{ label: "Mark ready for pickup", status: "ready_for_pickup", primary: true }]
};
const partnerActions = {
  ready_for_pickup: [{ label: "Picked up from restaurant", status: "picked_up", primary: true }],
  picked_up: [{ label: "Start delivery", status: "out_for_delivery", primary: true }],
  out_for_delivery: [{ label: "Mark delivered", status: "delivered", primary: true }]
};

export default function TrackOrder({ onToast }) {
  const { id } = useParams();
  const [searchParams, setSearchParams] = useSearchParams();
  const user = useSelector((state) => state.auth.user);
  const [order, setOrder] = useState(null);
  const [tracking, setTracking] = useState(null);
  const [paying, setPaying] = useState(false);
  const [actionBusy, setActionBusy] = useState("");
  const [qrOpen, setQrOpen] = useState(false);
  const [riderPosition, setRiderPosition] = useState(null);
  const [sharingLocation, setSharingLocation] = useState(false);
  const watchRef = useRef(null);
  const lastLocationSent = useRef(0);
  const [now, setNow] = useState(() => Date.now());
  const [rating, setRating] = useState(0);
  const [review, setReview] = useState("");
  const [ratingBusy, setRatingBusy] = useState(false);
  const [deliveryCode, setDeliveryCode] = useState("");

  const loadOrder = useCallback(() => api.get(`/orders/${id}`)
    .then(({ data }) => setOrder(data.order))
    .catch((error) => onToast(getErrorMessage(error))), [id, onToast]);

  const loadTracking = useCallback(() => api.get(`/orders/${id}/tracking`)
    .then(({ data }) => setTracking(data.tracking))
    .catch(() => setTracking(null)), [id]);

  useEffect(() => { loadOrder(); }, [loadOrder]);
  useEffect(() => { loadTracking(); }, [loadTracking, order?.status]);

  useEffect(() => {
    const socket = io(socketUrl, { withCredentials: true, auth: { appRole: "customer" } });
    socket.on("connect", () => socket.emit("order:join", id));
    socket.on("order:status", (updated) => setOrder((previous) => ({ ...updated, deliveryCode: updated.deliveryCode || previous?.deliveryCode })));
    socket.on("order:payment", () => loadOrder());
    socket.on("order:assigned", () => loadOrder());
    socket.on("partner:location", ({ lat, lng } = {}) => {
      if (Number.isFinite(lat) && Number.isFinite(lng)) setRiderPosition([lng, lat]);
    });
    return () => socket.disconnect();
  }, [id, loadOrder]);

  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);

  useEffect(() => () => {
    if (watchRef.current !== null && navigator.geolocation) navigator.geolocation.clearWatch(watchRef.current);
  }, []);

  useEffect(() => {
    if (order && searchParams.get("pay") === "qr" && order.paymentStatus !== "paid") setQrOpen(true);
  }, [order?._id]);

  const live = useMemo(() => {
    if (!tracking) return { progress: 0, point: null, traveled: [] };
    let progress = 0;
    if (order?.status === "delivered") progress = 1;
    else if (tracking.pickupAt && rideStatuses.includes(order?.status)) {
      const elapsed = (now - new Date(tracking.pickupAt).getTime()) / 1000;
      progress = Math.min(1, Math.max(0, elapsed / tracking.durationSeconds));
    }
    return { progress, ...sliceRoute(tracking.route.coordinates, progress) };
  }, [tracking, order?.status, now]);

  if (!order) return <div className="page-loading">Finding your order...</div>;

  const current = steps.indexOf(order.status);
  const cancelled = order.status === "cancelled" || order.status === "rejected";
  const customerId = typeof order.customerId === "string" ? order.customerId : order.customerId?._id;
  const partnerId = typeof order.partnerId === "string" ? order.partnerId : order.partnerId?._id;
  const isCustomer = user?._id === customerId;
  const canPay = order.paymentMode === "razorpay" && order.paymentStatus !== "paid" && !cancelled && isCustomer;
  const canCancel = isCustomer && (order.status === "placed" || order.status === "accepted");
  const restaurantId = order.restaurantId?._id;
  const canManageRestaurant = user?.role === "restaurant" && user?.restaurantId === restaurantId;
  const canManageDelivery = user?.role === "partner" && partnerId === user?._id;
  const actions = canManageRestaurant ? restaurantActions[order.status] ?? [] : canManageDelivery ? partnerActions[order.status] ?? [] : [];
  const historyTime = (status) => order.statusHistory?.find((entry) => entry.status === status)?.createdAt;

  const remainingSeconds = tracking ? tracking.durationSeconds * (1 - live.progress) : 0;
  const remainingMeters = tracking ? tracking.distanceMeters * (1 - live.progress) : 0;
  const travelMinutes = tracking ? Math.ceil(tracking.durationSeconds / 60) : 20;
  const prepMinutes = order.restaurantId?.prepTimeMins ?? 25;
  const eta = order.status === "delivered" ? "Delivered"
    : cancelled ? "Order closed"
    : order.status === "picked_up" || order.status === "out_for_delivery" ? (tracking ? formatEta(remainingSeconds) : "On the way")
    : order.status === "ready_for_pickup" ? (tracking ? formatEta(tracking.durationSeconds + 120) : "Waiting for a rider")
    : `${prepMinutes + travelMinutes} mins`;

  const updateStatus = async (status, { confirmText } = {}) => {
    if (confirmText && !window.confirm(confirmText)) return;
    setActionBusy(status);
    try {
      const { data } = await api.patch(`/orders/${id}/status`, { status, ...(status === "delivered" ? { deliveryCode } : {}) });
      setOrder(data.order);
      onToast(status === "cancelled" ? "Order cancelled." : "Order updated.");
    } catch (error) {
      onToast(getErrorMessage(error));
    } finally {
      setActionBusy("");
    }
  };

  const toggleLocationSharing = () => {
    if (sharingLocation) {
      if (watchRef.current !== null) navigator.geolocation.clearWatch(watchRef.current);
      watchRef.current = null;
      setSharingLocation(false);
      return;
    }
    if (!navigator.geolocation) {
      onToast("This device does not support live location.");
      return;
    }
    watchRef.current = navigator.geolocation.watchPosition(async ({ coords }) => {
      if (Date.now() - lastLocationSent.current < 8000) return;
      lastLocationSent.current = Date.now();
      try {
        await api.post("/partners/location", { lat: coords.latitude, lng: coords.longitude, isAvailable: true });
      } catch {
        // Retry on the next GPS tick.
      }
    }, () => {
      onToast("Could not read your location. Check browser permissions.");
      setSharingLocation(false);
    }, { enableHighAccuracy: true, maximumAge: 5000, timeout: 15000 });
    setSharingLocation(true);
  };

  const payNow = async () => {
    setPaying(true);
    await startRazorpayPayment(order, {
      name: user?.name,
      email: user?.email,
      onSuccess: () => {
        setPaying(false);
        onToast("Payment successful!");
        setOrder((previous) => ({ ...previous, paymentStatus: "paid" }));
        loadOrder();
      },
      onDismiss: () => setPaying(false),
      onFailure: (error) => { setPaying(false); onToast(getErrorMessage(error)); }
    });
  };

  const paymentReceived = () => {
    setOrder((previous) => ({ ...previous, paymentStatus: "paid" }));
    onToast("Payment received. Your order is confirmed!");
    setQrOpen(false);
    loadOrder();
  };

  const closeQr = async () => {
    setQrOpen(false);
    if (order?.paymentStatus !== "paid" && order?.status === "placed") {
      try {
        const { data } = await api.patch(`/orders/${id}/status`, { status: "cancelled", reason: "Payment was cancelled" });
        setOrder(data.order);
        onToast("Payment cancelled. The order was not placed.");
      } catch (error) { onToast(getErrorMessage(error)); }
    }
    if (searchParams.get("pay")) setSearchParams({}, { replace: true });
  };
  const submitRating = async (event) => {
    event.preventDefault();
    if (!rating) return;
    setRatingBusy(true);
    try { await api.post(`/orders/${id}/rating`, { rating, review }); setOrder((previous) => ({ ...previous, rating, review })); onToast("Thanks for rating your meal!"); }
    catch (error) { onToast(getErrorMessage(error)); } finally { setRatingBusy(false); }
  };

  return <div className="track-page">
    <Link to="/orders" className="back-link">← All orders</Link>
    <div className="track-heading">
      <div>
        <span className="eyebrow">ORDER #{order.orderNumber}</span>
        <h1>{order.status === "delivered" ? <>Delivered with <em>✦</em></> : cancelled ? <>This order was <em>{order.status}.</em></> : <>Your food is <em>on its way.</em></>}</h1>
        <p>{order.restaurantId?.name || "Your restaurant"} · {order.items.length} item{order.items.length > 1 ? "s" : ""} · {order.address?.line1}, {order.address?.city}</p>
      </div>
      <span className={`big-status status-${order.status}`}>{labels[order.status] || order.status}</span>
    </div>

    <div className="track-grid">
      <div className="track-card map-card">
        {tracking ? <LiveMap
          route={tracking.route.coordinates}
          traveled={live.traveled}
          restaurant={tracking.restaurant.coordinates}
          destination={tracking.destination.coordinates}
          courier={order.partnerId && rideStatuses.includes(order.status) ? riderPosition ?? live.point : null}
        /> : <MapPreview live={!cancelled && current >= 4 && current < 6} />}

        <div className="live-metrics">
          <div><span className="eyebrow">ESTIMATED ARRIVAL</span><strong>{eta}</strong></div>
          {tracking && (order.status === "picked_up" || order.status === "out_for_delivery") && <div><span className="eyebrow">DISTANCE LEFT</span><strong>{formatDistance(remainingMeters)}</strong></div>}
          <div><span className="eyebrow">DELIVERY PARTNER</span><strong>{order.partnerId?.name || "Assigning soon"}</strong></div>
        </div>
        <div className="map-legend">
          <span><i className="legend-dot restaurant" /> Restaurant</span>
          <span><i className="legend-dot home" /> Your address</span>
          {order.partnerId && <span><i className="legend-dot courier" /> Live rider</span>}
        </div>
        {tracking?.source === "straight-line" && <small className="map-source-note">Showing an approximate route — the live road route is temporarily unavailable.</small>}
      </div>

      <div className="track-card timeline-card">
        <span className="eyebrow">LIVE UPDATES</span>
        {cancelled && <p className="cancel-note">This order was {order.status}. {order.cancellationReason || "It is closed and will not receive further updates."}</p>}
        <div className="timeline">
          {steps.map((step, index) => <div className={index <= current ? "timeline-step done" : "timeline-step"} key={step}>
            <span>{index <= current ? "✓" : ""}</span>
            <div>
              <b>{labels[step]}</b>
              {historyTime(step) && <small>{new Date(historyTime(step)).toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit" })}</small>}
            </div>
          </div>)}
        </div>
        {order.partnerId && <div className="rider-card">
          <span className="rider-avatar">🛵</span>
          <div><span className="eyebrow">YOUR RIDER</span><b>{order.partnerId.name}</b>{order.partnerId.phone && <small>{order.partnerId.phone}</small>}</div>
        </div>}
      </div>
    </div>

    {actions.length > 0 && <div className="order-actions">
      <span className="eyebrow">MANAGE THIS ORDER</span>
      <div>
        {actions.map((action) => <button
          key={action.status}
          className={action.primary ? "primary-button" : action.danger ? "ghost-button danger" : "ghost-button"}
          disabled={Boolean(actionBusy)}
          onClick={() => updateStatus(action.status, { confirmText: action.status === "rejected" ? "Reject this order?" : undefined })}
        >{actionBusy === action.status ? "Updating…" : action.label}</button>)}
        {canManageDelivery && <button className={sharingLocation ? "ghost-button sharing" : "ghost-button"} onClick={toggleLocationSharing}>
          {sharingLocation ? "● Sharing live location" : "Share live location"}
        </button>}
      </div>
    </div>}

    {canCancel && <div className="order-actions">
      <span className="eyebrow">CHANGED YOUR MIND?</span>
      <div>
        <button className="ghost-button danger" disabled={Boolean(actionBusy) || paying}
          onClick={() => updateStatus("cancelled", { confirmText: "Cancel this order? The restaurant will be notified immediately." })}>
          {actionBusy === "cancelled" ? "Cancelling…" : "Cancel order"}
        </button>
      </div>
    </div>}

    {isCustomer && order.status !== "delivered" && order.deliveryCode && <div className="track-card delivery-code-card"><span className="eyebrow">DELIVERY CODE</span><h3>{order.deliveryCode}</h3><p>Share this code with the driver only when your order arrives.</p></div>}
    {canManageDelivery && order.status === "out_for_delivery" && <div className="track-card delivery-code-card"><span className="eyebrow">CUSTOMER DELIVERY CODE</span><input inputMode="numeric" maxLength="4" value={deliveryCode} onChange={(event) => setDeliveryCode(event.target.value.replace(/\D/g, "").slice(0, 4))} placeholder="Enter 4-digit code" /><p>Ask the customer for the code before marking delivered.</p></div>}
    <div className="track-card order-items">
      <span className="eyebrow">WHAT YOU ORDERED</span>
      {order.items.map((item) => <div className="summary-item" key={item.menuItemId}>
        <span><b>{item.quantity} ×</b> {item.name}{item.addOns?.length > 0 && <small className="summary-addons">{item.addOns.map((addOn) => addOn.name).join(", ")}</small>}</span>
        <strong>₹{lineTotal(item)}</strong>
      </div>)}
      <div className="summary-lines">
        <div><span>Item total</span><b>₹{order.amountBreakup.itemTotal}</b></div>
        <div><span>Delivery fee</span><b>{order.amountBreakup.deliveryFee === 0 ? "Free" : `₹${order.amountBreakup.deliveryFee}`}</b></div>
        <div><span>Taxes & charges</span><b>₹{order.amountBreakup.taxes}</b></div>
        {order.amountBreakup.discount > 0 && <div className="discount-line"><span>Coupon discount</span><b>-₹{order.amountBreakup.discount}</b></div>}
      </div>
      <div className="summary-total"><span>Total {order.paymentStatus === "paid" ? "paid" : "due"}</span><strong>₹{order.amountBreakup.grandTotal}</strong></div>
      {isCustomer && order.status === "delivered" && <form className="rating-box" onSubmit={submitRating}><span className="eyebrow">HOW WAS IT?</span><div className="stars">{[1, 2, 3, 4, 5].map((value) => <button type="button" key={value} className={value <= (rating || order.rating || 0) ? "star active" : "star"} onClick={() => setRating(value)} aria-label={`${value} stars`}>★</button>)}</div>{!order.rating && <><textarea placeholder="Tell us about your meal (optional)" value={review} onChange={(event) => setReview(event.target.value)} /><button className="primary-button" disabled={ratingBusy}>{ratingBusy ? "Saving..." : "Submit rating"}</button></>}</form>}
      <div className="payment-row">
        <span className={order.paymentStatus === "paid" ? "payment-chip paid" : "payment-chip"}>
          {order.paymentMode === "cod" ? "Cash on delivery" : order.paymentStatus === "paid" ? "Paid via Razorpay" : "Payment pending"}
        </span>
        {canPay && <div className="pay-actions">
          <button className="ghost-button" onClick={() => setQrOpen(true)} disabled={paying}>Scan UPI QR</button>
          <button className="primary-button pay-now" onClick={payNow} disabled={paying}>{paying ? "Opening Razorpay..." : `Pay ₹${order.amountBreakup.grandTotal} now`}</button>
        </div>}
      </div>
      {cancelled && order.paymentStatus === "paid" && <p className="refund-note">This order was paid online. Contact support to request a refund to your original payment method; cancelled unpaid QR links are closed automatically.</p>}
    </div>

    {qrOpen && <QrPayment order={order} onPaid={paymentReceived} onClose={closeQr} />}
  </div>;
}
