import { Link } from "react-router-dom";

export default function InfoPage({ kind }) {
  const privacy = kind === "privacy";
  const content = {
    privacy: { title: <>Privacy <em>Policy.</em></>, paragraphs: ["We use your account details, delivery address and order information only to provide and improve the Nibble service. Authentication cookies are httpOnly and are not sold to third parties.", "You can contact support@nibble.dev to request help with your account or data."] },
    terms: { title: <>Terms of <em>Service.</em></>, paragraphs: ["Nibble connects customers with local restaurants for food delivery. Menu availability, delivery times and prices may change based on restaurant operations. Please check your order before placing it.", "By using Nibble, you agree to use the service lawfully and provide accurate delivery information. Payments and refunds follow the applicable checkout terms."] },
    contact: { title: <>Contact <em>support.</em></>, paragraphs: ["Need help with an order, payment, account, or delivery? Our support team is ready to help.", "Email support@nibble.dev and include your order number when you need help with a specific order."] },
    feedback: { title: <>Send us <em>feedback.</em></>, paragraphs: ["Tell us what would make Nibble better. We welcome ideas about restaurants, menus, delivery, and the app experience.", "Email feedback@nibble.dev with your suggestion and we will pass it to the team."] }
  }[kind] || {};
  return <div className="info-page"><Link to="/" className="back-link">← Back home</Link><span className="eyebrow">NIBBLE</span><h1>{content.title}</h1><div className="info-card">{content.paragraphs?.map((paragraph) => <p key={paragraph}>{paragraph}</p>)}</div></div>;
}
