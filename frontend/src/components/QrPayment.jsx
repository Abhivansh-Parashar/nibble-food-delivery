import { useEffect, useRef, useState } from "react";
import { api, getErrorMessage } from "../api";

const testMode = import.meta.env.DEV && import.meta.env.VITE_ENABLE_TEST_PAYMENTS === "true";

export default function QrPayment({ order, onPaid, onClose }) {
  const [state, setState] = useState({ status: "creating" });
  const [attempt, setAttempt] = useState(0);
  const [testBusy, setTestBusy] = useState(false);
  const onPaidRef = useRef(onPaid);
  onPaidRef.current = onPaid;

  useEffect(() => {
    let active = true;
    let timer = null;

    if (testMode) {
      setState({ status: "test_ready" });
      return () => { active = false; };
    }

    const start = async () => {
      try {
        const { data } = await api.post(`/orders/${order._id}/payment/qr`);
        if (!active) return;
        setState({ status: "ready", ...data });
        const checkPayment = async () => {
          try {
            const { data: check } = await api.get(`/orders/${order._id}/payment/qr`);
            if (!active) return;
            if (check.paymentStatus === "paid") {
              clearInterval(timer);
              setState((previous) => ({ ...previous, status: "paid" }));
              onPaidRef.current?.();
              return true;
            } else if (check.qrStatus === "closed" || check.qrStatus === "expired" || check.qrStatus === "cancelled") {
              clearInterval(timer);
              setState((previous) => ({ ...previous, status: "expired" }));
              return true;
            }
          } catch {
            // Keep polling because Razorpay can briefly reject a status request.
          }
          return false;
        };
        const finished = await checkPayment();
        if (active && !finished) timer = setInterval(checkPayment, 3000);
      } catch (error) {
        if (active) setState({ status: "error", message: getErrorMessage(error) });
      }
    };

    start();
    return () => {
      active = false;
      clearInterval(timer);
    };
  }, [order._id, attempt]);

  const total = order.amountBreakup.grandTotal;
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
      {state.status === "error" && <div className="qr-placeholder error"><p>{state.message}</p><button className="primary-button" onClick={() => { setState({ status: "creating" }); setAttempt((value) => value + 1); }}>Try again</button></div>}
      {testMode && state.status === "test_ready" && <div className="qr-placeholder test-mode">Local application test mode. No Razorpay or UPI transaction will be created.</div>}
      {testMode && state.status !== "paid" && <button type="button" className="test-payment-button" onClick={simulateTestPayment} disabled={testBusy}>{testBusy ? "Completing test payment..." : "Simulate successful test payment"}</button>}

      {(state.status === "ready" || state.status === "paid" || state.status === "expired") && <div className="qr-body">
        <div className="qr-frame"><img src={state.qrImage} alt={`UPI QR code for ₹${total}`} /></div>
        <div className="qr-amount">₹{total}</div>
        <div className="qr-brand">Any UPI app · Razorpay</div>
        {state.status === "ready" && <p className="qr-wait"><span className="spinner small" /> Waiting for your payment…</p>}
        {state.status === "paid" && <p className="qr-wait paid">✓ Payment received. Thank you!</p>}
        {state.status === "expired" && <p className="qr-wait expired">This QR expired. <button className="text-button" onClick={() => { setState({ status: "creating" }); setAttempt((value) => value + 1); }}>Generate a new one</button></p>}
      </div>}

      <small className="qr-note">{testMode ? "Mock payment only. Use this flow for local demonstrations." : "Scan with any UPI app. The payment is verified securely through Razorpay."}</small>
    </div>
  </div>;
}
