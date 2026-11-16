import { Link } from "react-router-dom";

const offers = [
  ["NEW50", "50% off your first order", "Save up to ₹50 on orders above ₹199."],
  ["NIBBLE20", "20% off your next order", "Save up to ₹100 on orders above ₹299."],
  ["CAMPUS10", "Campus special", "Get ₹10 off on your next campus delivery."]
];

export default function Offers({ onToast }) {
  return <div className="directory-page offers-page">
    <Link to="/" className="back-link">← Back home</Link>
    <span className="eyebrow">MORE FOOD, LESS SPEND</span>
    <h1>Available <em>offers.</em></h1>
    <p className="directory-subtitle">Copy a code and apply it at checkout.</p>
    <div className="offers-grid">{offers.map(([code, title, description]) => <article className="offer-full-card" key={code}><span>🎁</span><div><h2>{title}</h2><p>{description}</p><b>{code}</b><button onClick={async () => {
      try {
        await navigator.clipboard.writeText(code);
        onToast(`${code} copied. Apply it at checkout.`);
      } catch {
        onToast(`Could not copy ${code}. Please copy it manually.`);
      }
    }}>Copy code</button></div></article>)}</div>
  </div>;
}
