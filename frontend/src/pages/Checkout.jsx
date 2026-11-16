import { useState } from "react";
import { useDispatch, useSelector } from "react-redux";
import { Link, useNavigate } from "react-router-dom";
import { api, getErrorMessage } from "../api";
import { clearCart, setCart } from "../store";
import MapPreview from "../components/MapPreview";
import { startRazorpayPayment } from "../payments";

const campusAddress = {
  label: "Campus",
  line1: "Chitkara University, Jansla",
  city: "Rajpura",
  postalCode: "140401",
  coords: { type: "Point", coordinates: [76.6592, 30.5165] }
};
const lineTotal = (item) => (item.unitPrice + (item.addOns ?? []).reduce((sum, addOn) => sum + addOn.price, 0)) * item.quantity;

export default function Checkout({ onToast }) {
  const cart = useSelector((state) => state.cart.cart);
  const user = useSelector((state) => state.auth.user);
  const dispatch = useDispatch();
  const navigate = useNavigate();
  const [paymentMode, setPaymentMode] = useState("cod");
  const [onlineFlow, setOnlineFlow] = useState("checkout");
  const [busy, setBusy] = useState(false);
  const [cartBusy, setCartBusy] = useState(false);
  const [address, setAddress] = useState(user?.addresses?.[0] ?? campusAddress);
  const [coupon, setCoupon] = useState("");
  const [appliedCoupon, setAppliedCoupon] = useState("");
  const [couponMessage, setCouponMessage] = useState("");

  if (!cart?.items?.length) return <div className="empty page-empty">
    <span>🛒</span>
    <h2>Your cart is taking a nap.</h2>
    <p>Find something delicious and bring it home.</p>
    <Link to="/" className="primary-button inline-button">Explore food →</Link>
  </div>;

  const itemTotal = cart.items.reduce((sum, item) => sum + lineTotal(item), 0);
  const deliveryFee = cart.restaurantId.deliveryFee || 0;
  const taxes = Math.round(itemTotal * 0.05 * 100) / 100;
  const discount = appliedCoupon === "NIBBLE20" && itemTotal >= 299 ? Math.min(Math.round(itemTotal * 0.2), 100) : appliedCoupon === "NEW50" && itemTotal >= 199 ? 50 : 0;
  const total = itemTotal + deliveryFee + taxes - discount;
  const applyCoupon = () => {
    const code = coupon.trim().toUpperCase();
    if ((code === "NIBBLE20" && itemTotal >= 299) || (code === "NEW50" && itemTotal >= 199)) {
      setAppliedCoupon(code); setCouponMessage(`${code} applied — you saved ₹${code === "NIBBLE20" ? Math.min(Math.round(itemTotal * 0.2), 100) : 50}.`);
    } else setCouponMessage("Try NIBBLE20 above ₹299 or NEW50 above ₹199.");
  };

  const changeQuantity = async (menuItemId, quantity) => {
    const items = cart.items.flatMap((item) => {
      if (item.menuItemId !== menuItemId) return [{ menuItemId: item.menuItemId, quantity: item.quantity, addOns: item.addOns ?? [] }];
      return quantity > 0 ? [{ menuItemId: item.menuItemId, quantity, addOns: item.addOns ?? [] }] : [];
    });
    setCartBusy(true);
    try {
      if (!items.length) {
        await api.delete("/cart");
        dispatch(clearCart());
        return;
      }
      const { data } = await api.put("/cart", { restaurantId: cart.restaurantId._id, items });
      dispatch(setCart(data.cart));
    } catch (error) {
      onToast(getErrorMessage(error));
    } finally {
      setCartBusy(false);
    }
  };

  const placeOrder = async (event) => {
    event.preventDefault();
    setBusy(true);
    let createdOrder = null;
    try {
      const { data } = await api.post("/orders", { address, paymentMode, couponCode: appliedCoupon || undefined });
      createdOrder = data.order;
      dispatch(clearCart());

      if (paymentMode === "razorpay" && onlineFlow === "qr") {
        navigate(`/orders/${createdOrder._id}?pay=qr`);
        onToast("Scan the UPI QR to complete your payment.");
        return;
      }

      if (paymentMode === "razorpay") {
        const cancelUnpaidOrder = async () => {
          try { await api.patch(`/orders/${createdOrder._id}/status`, { status: "cancelled", reason: "Payment was cancelled or not completed" }); } catch { /* order remains safely unpaid */ }
        };
        await startRazorpayPayment(createdOrder, {
          name: user?.name,
          email: user?.email,
          onSuccess: () => {
            navigate(`/orders/${createdOrder._id}`);
            onToast("Payment successful. Your order is in!");
          },
          onDismiss: () => {
            setBusy(false);
            cancelUnpaidOrder();
            navigate(`/orders/${createdOrder._id}`);
            onToast("Payment cancelled. The order was not placed.");
          },
          onFailure: (error) => {
            setBusy(false);
            cancelUnpaidOrder();
            navigate(`/orders/${createdOrder._id}`);
            onToast(getErrorMessage(error));
          }
        });
        return;
      }

      navigate(`/orders/${createdOrder._id}`);
      onToast("Order placed! The restaurant will confirm shortly.");
    } catch (error) {
      if (createdOrder) {
        try { await api.patch(`/orders/${createdOrder._id}/status`, { status: "cancelled", reason: "Payment could not be completed" }); } catch { /* preserve original payment error */ }
        navigate(`/orders/${createdOrder._id}`);
        onToast("Payment failed. The order was not placed.");
      } else {
        onToast(getErrorMessage(error));
      }
      setBusy(false);
    } finally {
      if (paymentMode === "cod") setBusy(false);
    }
  };

  return <div className="checkout-page">
    <div className="checkout-main">
      <Link to="/" className="back-link">← Keep browsing</Link>
      <span className="eyebrow">ALMOST THERE</span>
      <h1>Make it <em>yours.</em></h1>
      <form onSubmit={placeOrder}>
        <section className="checkout-card">
          <div className="card-heading"><span className="step">01</span><div><h2>Where should we deliver?</h2><p>Your food deserves a good view.</p></div></div>
          <div className="address-fields">
            <input placeholder="House / flat / hostel" required value={address.line1} onChange={(event) => setAddress({ ...address, line1: event.target.value })} />
            <div>
              <input placeholder="City" required value={address.city} onChange={(event) => setAddress({ ...address, city: event.target.value })} />
              <input placeholder="PIN code" value={address.postalCode ?? ""} onChange={(event) => setAddress({ ...address, postalCode: event.target.value })} />
            </div>
          </div>
          <MapPreview />
        </section>
        <section className="checkout-card">
          <div className="card-heading"><span className="step">02</span><div><h2>How are you paying?</h2><p>No stress, just good food.</p></div></div>
          <div className="payment-options">
            <button type="button" className={paymentMode === "cod" ? "payment-option selected" : "payment-option"} onClick={() => setPaymentMode("cod")}>
              <span>💵</span><div><b>Cash on delivery</b><small>Pay when your food arrives</small></div><i>✓</i>
            </button>
            <button type="button" className={paymentMode === "razorpay" ? "payment-option selected" : "payment-option"} onClick={() => setPaymentMode("razorpay")}>
              <span>⚡</span><div><b>Pay online</b><small>Cards, UPI & wallets via Razorpay</small></div><i>✓</i>
            </button>
          </div>
          {paymentMode === "razorpay" && <div className="online-flows">
            <button type="button" className={onlineFlow === "checkout" ? "flow-option selected" : "flow-option"} onClick={() => setOnlineFlow("checkout")}>
              <b>Razorpay checkout</b><small>Pay by UPI app, card, wallet or netbanking</small>
            </button>
            <button type="button" className={onlineFlow === "qr" ? "flow-option selected" : "flow-option"} onClick={() => setOnlineFlow("qr")}>
              <b>Scan UPI QR</b><small>Place the order, then scan a QR to pay</small>
            </button>
          </div>}
        </section>
        <button className="primary-button place-order" disabled={busy}>{busy ? "Placing your order..." : `Place order · ₹${total}`}</button>
      </form>
    </div>

    <aside className="order-summary">
      <span className="eyebrow">YOUR ORDER</span>
      <h2>{cart.restaurantId.name}</h2>
      {cart.items.map((item, index) => <div className="summary-item editable" key={`${item.menuItemId}-${index}`}>
        <div className="summary-copy">
          <span>{item.name}
            {item.addOns?.length > 0 && <small className="summary-addons">{item.addOns.map((addOn) => addOn.name).join(", ")}</small>}
          </span>
          <div className="qty-controls">
            <button type="button" onClick={() => changeQuantity(item.menuItemId, item.quantity - 1)} disabled={cartBusy} aria-label={`Reduce ${item.name}`}>−</button>
            <b>{item.quantity}</b>
            <button type="button" onClick={() => changeQuantity(item.menuItemId, item.quantity + 1)} disabled={cartBusy || item.quantity >= 20} aria-label={`Add another ${item.name}`}>+</button>
            <button type="button" className="remove-item" onClick={() => changeQuantity(item.menuItemId, 0)} disabled={cartBusy}>Remove</button>
          </div>
        </div>
        <strong>₹{lineTotal(item)}</strong>
      </div>)}
      <div className="summary-lines">
        <div><span>Item total</span><b>₹{itemTotal}</b></div>
        <div><span>Delivery fee</span><b>{deliveryFee === 0 ? "Free" : `₹${deliveryFee}`}</b></div>
        <div><span>Taxes & charges</span><b>₹{taxes}</b></div>
        {discount > 0 && <div className="discount-line"><span>Coupon ({appliedCoupon})</span><b>-₹{discount}</b></div>}
      </div>
      <div className="coupon-box"><input placeholder="Coupon code" value={coupon} onChange={(event) => setCoupon(event.target.value)} /><button type="button" className="ghost-button" onClick={applyCoupon}>Apply</button><small>{couponMessage}</small></div>
      <div className="summary-total"><span>Total</span><strong>₹{total}</strong></div>
      <div className="trust-note">✦ Your order is protected by Nibble's happy-food promise.</div>
    </aside>
  </div>;
}
