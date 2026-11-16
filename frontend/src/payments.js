import { api } from "./api";

let scriptPromise = null;

export function loadRazorpay() {
  if (window.Razorpay) return Promise.resolve(window.Razorpay);
  if (!scriptPromise) {
    scriptPromise = new Promise((resolve, reject) => {
      const script = document.createElement("script");
      script.src = "https://checkout.razorpay.com/v1/checkout.js";
      script.onload = () => (window.Razorpay ? resolve(window.Razorpay) : reject(new Error("Could not load the payment window.")));
      script.onerror = () => reject(new Error("Could not load the payment window."));
      document.body.appendChild(script);
    });
  }
  return scriptPromise;
}

export async function startRazorpayPayment(order, { name, email, onSuccess, onDismiss, onFailure } = {}) {
  try {
    const { data: payment } = await api.post(`/orders/${order._id}/payment`);
    const Razorpay = await loadRazorpay();
    const checkout = new Razorpay({
      key: payment.keyId,
      amount: payment.paymentOrder.amount,
      currency: "INR",
      name: "Nibble",
      description: `Order ${order.orderNumber}`,
      order_id: payment.paymentOrder.id,
      prefill: { name: name ?? "", email: email ?? "" },
      theme: { color: "#ff5b1f" },
      handler: async (response) => {
        try {
          await api.post(`/orders/${order._id}/payment/verify`, {
            razorpayPaymentId: response.razorpay_payment_id,
            razorpaySignature: response.razorpay_signature
          });
          onSuccess?.();
        } catch (error) {
          onFailure?.(error);
        }
      },
      modal: { ondismiss: () => onDismiss?.() }
    });
    checkout.open();
  } catch (error) {
    onFailure?.(error);
  }
}
