import { useEffect, useRef, useState } from "react";
import { api, getErrorMessage } from "../api";

const testMode = import.meta.env.DEV && import.meta.env.VITE_ENABLE_TEST_PAYMENTS === "true";
const pollEveryMs = 3000;

// Razorpay returns close_by in seconds; accept milliseconds as well.
const expiryInMs = (expiresAt) => {
  const value = Number(expiresAt);
  if (!Number.isFinite(value) || value <= 0) return null;
  return value > 1e12 ? value : value * 1000;
};

export default function QrPayment({ order, onPaid, onClose }) {
  const [state, setState] = useState({ status: "creating" });
  const [attempt, setAttempt] = useState(0);
  const [imageFailed, setImageFailed] = useState(false);
  const [testBusy, setTestBusy] = useState(false);
  const onPaidRef = useRef(onPaid);
  onPaidRef.current = onPaid;
  const generationRef = useRef({ key: null, promise: null });

  const retry = () => {
    generationRef.current = { key: null, promise: null };
    setImageFailed(false);
    setState({ status: "creating" });
    setAttempt((value) => value + 1);
  };

  useEffect(() => {
    let active = true;
    let poll = null;
    let expiresAtMs = null;
    setImageFailed(false);
    setState({ status: "creating" });

    if (testMode) {
      setState({ status: "test_ready" });
      return () => { active = false; };
    }

    const orderId = order._id;
    const key = `${orderId}:${attempt}`;
    // Reuse the in-flight request so re-renders (including React StrictMode)
    // do not ask Razorpay for duplicate QR codes.
    if (generationRef.current.key !== key) {
      generationRef.current = { key, promise: api.post(`/orders/${orderId}/payment/qr`).then(({ data }) => data) };
    }

    const stop = () => {
      if (poll) clearInterval(poll);
      poll = null;
    };

    const markExpired = () => {
      setState((previous) => (previous.status === "paid" ? previous : { ...previous, status: "expired" }));
      stop();
    };

    const checkPayment = async () => {
      try {
        const { data } = await api.get(`/orders/${orderId}/payment/qr`);
        if (!active) return true;
        if (data.paymentStatus === "paid") {
          setState((previous) => ({ ...previous, status: "paid" }));
          onPaidRef.current?.();
          stop();
          return true;
        }
        if (data.expired || ["closed", "expired", "cancelled"].includes(data.qrStatus)) {
          markExpired();
          return true;
        }
      } catch {
        // Razorpay can briefly reject a status request; keep polling until expiry.
      }
      return false;
    };

    const tick = async () => {
      if (!active) return;
      if (expiresAtMs && Date.now() >= expiresAtMs) {
        markExpired();
        return;
      }
      await checkPayment();
    };

    generationRef.current.promise
      .then((data) => {
        if (!active) return;
        expiresAtMs = expiryInMs(data.expiresAt);
        setState({ status: "ready", qrImage: data.qrImage, expiresAt: data.expiresAt, amount: data.amount });
        poll = setInterval(tick, pollEveryMs);
        tick();
      })
      .catch((error) => {
        if (active) setState({ status: "error", message: getErrorMessage(error) });
      });

    return () => {
      active = false;
      stop();
    };
  }, [order._id, attempt]);

  const total = state.amount ? state.amount / 100 : order.amountBreakup.grandTotal;
  const showQr = ["ready", "paid", "expired"].includes(state.status) && !(state.status === "ready" && imageFailed);

  const simulateTestPayment = async () => {
    setTestBusy(true);
    try {
      await api.post(`/orders/${order._id}/payment/test`);
      setState((previous) => ({ ...previous, status: "paid" }));
      onPaidRef.current?.();
    } catch (error) {
      setState((previous) => ({ ...previous, status: "error", message: getErrorMessage(error) }));
    } finally {
      setTestBusy(false);
    }
  };

  return <div className="modal-backdrop" onClick={onClose} role="presentation">
    <div className="qr-modal" onClick={(event) => event.stopPropagation()} role="dialog" aria-modal="true" aria-label="Pay by UPI QR">
      <button className="modal-close" onClick={onClose} aria-label="Close">×</button>
      <span className="eyebrow">UPI · SCAN & PAY</span>
      <h2>Pay <em>₹{total}</em></h2>
      <p className="qr-subtitle">Scan this QR with GPay, PhonePe, Paytm or any UPI app.</p>

      {state.status === "creating" && <div className="qr-placeholder"><span className="spinner" />Generating a secure QR…</div>}
      {state.status === "error" && <div className="qr-placeholder error"><p>{state.message}</p><button className="primary-button" onClick={retry}>Try again</button></div>}
      {state.status === "ready" && imageFailed && <div className="qr-placeholder error"><p>We could not load the UPI QR image.</p><button className="primary-button" onClick={retry}>Generate a new QR</button></div>}
      {testMode && state.status === "test_ready" && <div className="qr-placeholder test-mode">Local application test mode. No Razorpay or UPI transaction will be created.</div>}
      {testMode && state.status !== "paid" && <button type="button" className="test-payment-button" onClick={simulateTestPayment} disabled={testBusy}>{testBusy ? "Completing test payment..." : "Simulate successful test payment"}</button>}

      {showQr && <div className="qr-body">
        <div className="qr-frame">
          <img
            key={state.qrImage}
            src={state.qrImage}
            alt={`UPI QR code for ₹${total}`}
            onError={() => setImageFailed(true)}
          />
        </div>
        <div className="qr-amount">₹{total}</div>
        <div className="qr-brand">Any UPI app · Razorpay</div>
        {state.status === "ready" && <p className="qr-wait"><span className="spinner small" /> Waiting for your payment…</p>}
        {state.status === "paid" && <p className="qr-wait paid">✓ Payment received. Thank you!</p>}
        {state.status === "expired" && <p className="qr-wait expired">This QR expired. <button className="text-button" onClick={retry}>Generate a new one</button></p>}
      </div>}

      <small className="qr-note">{testMode ? "Mock payment only. Use this flow for local demonstrations." : "Scan with any UPI app. The payment is verified securely through Razorpay."}</small>
    </div>
  </div>;
}
