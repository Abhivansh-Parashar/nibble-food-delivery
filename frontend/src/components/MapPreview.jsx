export default function MapPreview({ live = false }) {
  return <div className="map-preview"><div className="map-grid" /><span className="map-road road-one" /><span className="map-road road-two" /><div className="map-pin">{live ? "✦" : "⌖"}</div>{live && <div className="delivery-scooter">⌁</div>}<div className="map-label">{live ? "Your delivery is moving" : "Live tracking available"}</div></div>;
}
