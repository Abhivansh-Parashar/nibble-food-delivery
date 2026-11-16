import { useEffect, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { useDispatch, useSelector } from "react-redux";
import { api, getErrorMessage } from "../api";
import { setCart } from "../store";

const statusLabels = {
  placed: "Placed", accepted: "Accepted", preparing: "Preparing",
  ready_for_pickup: "Ready", picked_up: "Picked up", out_for_delivery: "On the way",
  delivered: "Delivered", cancelled: "Cancelled", rejected: "Rejected"
};

export default function Orders({ onToast }) {
  const user = useSelector((state) => state.auth.user);
  const dispatch = useDispatch();
  const navigate = useNavigate();
  const [orders, setOrders] = useState([]);
  const [reordering, setReordering] = useState("");

  useEffect(() => { api.get("/orders").then(({ data }) => setOrders(data.orders)).catch(() => {}); }, []);

  const reorder = async (order) => {
    setReordering(order._id);
    try {
      const { data } = await api.post(`/orders/${order._id}/reorder`);
      dispatch(setCart(data.cart));
      if (data.skipped > 0) onToast(`${data.skipped} item(s) were unavailable and removed from your reorder.`);
      navigate("/checkout");
    } catch (error) {
      onToast(getErrorMessage(error));
    } finally {
      setReordering("");
    }
  };

  return <div className="orders-page">
    <span className="eyebrow">YOUR NIBBLE JOURNEY</span>
    <h1>Orders, <em>past & present.</em></h1>
    <p className="page-subtitle">{user?.role === "customer" ? "The good times are all here." : "Every order assigned to you, in one place."}</p>
    {orders.length ? <div className="orders-list">{orders.map((order) => <div className="order-row" key={order._id}>
      <Link to={`/orders/${order._id}`} className="order-row-link">
        <div className="order-icon">{order.status === "delivered" ? "✓" : order.status === "cancelled" || order.status === "rejected" ? "×" : "⌁"}</div>
        <div className="order-details">
          <h3>{order.restaurantId?.name || `Order #${order.orderNumber}`}</h3>
          <p>{order.items.map((item) => `${item.quantity} × ${item.name}`).join(", ")}</p>
          <small>#{order.orderNumber} · {new Date(order.createdAt).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" })}</small>
        </div>
        <div className="order-status">
          <span className={`status status-${order.status}`}>{statusLabels[order.status] || order.status}</span>
          <b>₹{order.amountBreakup.grandTotal}</b>
          <span>→</span>
        </div>
      </Link>
      <div className="order-row-actions">
        <Link to={`/orders/${order._id}`} className="ghost-button">Track order</Link>
        {user?.role === "customer" && <button className="ghost-button" onClick={() => reorder(order)} disabled={Boolean(reordering)}>
          {reordering === order._id ? "Adding…" : "Reorder"}
        </button>}
      </div>
    </div>)}</div> : <div className="empty page-empty">
      <span>◡</span><h2>No orders yet.</h2><p>Your first great meal is one click away.</p>
      <Link to="/" className="primary-button inline-button">Find a vibe →</Link>
    </div>}
  </div>;
}
