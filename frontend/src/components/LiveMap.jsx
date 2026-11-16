import { useEffect, useRef } from "react";
import L from "leaflet";
import "leaflet/dist/leaflet.css";

const toLatLng = ([lng, lat]) => [lat, lng];

const pinIcon = (emoji, variant) => L.divIcon({
  className: "map-marker-wrap",
  html: `<span class="map-marker ${variant}">${emoji}</span>`,
  iconSize: [38, 38],
  iconAnchor: [19, 19]
});

const restaurantIcon = pinIcon("🍽", "restaurant");
const homeIcon = pinIcon("🏠", "home");
const courierIcon = pinIcon("🛵", "courier");

export default function LiveMap({ route, traveled, restaurant, destination, courier }) {
  const containerRef = useRef(null);
  const mapRef = useRef(null);
  const layersRef = useRef({});
  const fitKeyRef = useRef("");

  useEffect(() => {
    if (!containerRef.current || mapRef.current) return undefined;
    const map = L.map(containerRef.current, {
      zoomControl: true,
      scrollWheelZoom: false,
      attributionControl: true
    }).setView([20, 0], 2);

    L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
      maxZoom: 19,
      attribution: "&copy; OpenStreetMap contributors"
    }).addTo(map);

    mapRef.current = map;
    const resize = setTimeout(() => map.invalidateSize(), 120);
    return () => {
      clearTimeout(resize);
      map.remove();
      mapRef.current = null;
      layersRef.current = {};
      fitKeyRef.current = "";
    };
  }, []);

  useEffect(() => {
    const map = mapRef.current;
    if (!map || !route?.length) return undefined;
    const points = route.map(toLatLng);
    const layers = layersRef.current;
    const key = `${route[0].join(",")}|${route.at(-1).join(",")}|${route.length}`;

    [layers.route, layers.casing, layers.traveled, layers.restaurant, layers.destination]
      .filter(Boolean)
      .forEach((layer) => layer.remove());

    layers.casing = L.polyline(points, { color: "#ffffff", weight: 9, opacity: 0.9 }).addTo(map);
    layers.route = L.polyline(points, { color: "#ff5b1f", weight: 5, opacity: 0.85, lineCap: "round" }).addTo(map);
    layers.traveled = L.polyline([], { color: "#241c18", weight: 5, opacity: 0.9, lineCap: "round" }).addTo(map);

    if (restaurant) {
      layers.restaurant = L.marker(toLatLng(restaurant), { icon: restaurantIcon, title: "Restaurant" })
        .addTo(map).bindTooltip("Restaurant", { direction: "top", offset: [0, -16] });
    }
    if (destination) {
      layers.destination = L.marker(toLatLng(destination), { icon: homeIcon, title: "Delivery address" })
        .addTo(map).bindTooltip("Deliver here", { direction: "top", offset: [0, -16] });
    }

    if (fitKeyRef.current !== key) {
      map.fitBounds(L.latLngBounds(points), { padding: [38, 38] });
      fitKeyRef.current = key;
    }
    return undefined;
  }, [route, restaurant, destination]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    const layers = layersRef.current;
    if (courier) {
      const position = toLatLng(courier);
      if (layers.courier) layers.courier.setLatLng(position);
      else layers.courier = L.marker(position, { icon: courierIcon, zIndexOffset: 1000, title: "Delivery partner" }).addTo(map);
    }
    if (traveled?.length && layers.traveled) layers.traveled.setLatLngs(traveled.map(toLatLng));
  }, [courier, traveled]);

  return <div className="live-map" ref={containerRef} role="img" aria-label="Live map of your delivery route" />;
}
