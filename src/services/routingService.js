const OSRM_BASE = "https://router.project-osrm.org/route/v1/driving";
const CACHE_TTL_MS = 10 * 60 * 1000;
const AVG_SPEED_MPS = 22 / 3.6; // ~22 km/h fallback speed for city delivery
const cache = new Map();

const toRadians = (value) => (value * Math.PI) / 180;

export function haversineMeters([lng1, lat1], [lng2, lat2]) {
  const earthRadius = 6371000;
  const dLat = toRadians(lat2 - lat1);
  const dLng = toRadians(lng2 - lng1);
  const a = Math.sin(dLat / 2) ** 2
    + Math.cos(toRadians(lat1)) * Math.cos(toRadians(lat2)) * Math.sin(dLng / 2) ** 2;
  return 2 * earthRadius * Math.asin(Math.sqrt(a));
}

function straightLine(from, to) {
  const distance = haversineMeters(from, to);
  return {
    coordinates: [from, to],
    distanceMeters: distance,
    durationSeconds: Math.max(60, Math.round(distance / AVG_SPEED_MPS)),
    source: "straight-line"
  };
}

/**
 * Returns the driving route between two [lng, lat] points.
 * Uses the public OSRM service (cached) and falls back to a straight line
 * when the router is unreachable so tracking never breaks the app.
 */
export async function getRoute(from, to) {
  const key = `${from.join(",")};${to.join(",")}`;
  const cached = cache.get(key);
  if (cached && Date.now() - cached.at < CACHE_TTL_MS) return cached.value;

  let value;
  try {
    const url = `${OSRM_BASE}/${from[0]},${from[1]};${to[0]},${to[1]}?overview=full&geometries=geojson&alternatives=false&steps=false`;
    const response = await fetch(url, { signal: AbortSignal.timeout(6000) });
    if (!response.ok) throw new Error(`OSRM responded ${response.status}`);
    const data = await response.json();
    const route = data.routes?.[0];
    if (!route?.geometry?.coordinates?.length) throw new Error("OSRM returned no route");
    value = {
      coordinates: route.geometry.coordinates,
      distanceMeters: route.distance,
      durationSeconds: Math.max(60, Math.round(route.duration)),
      source: "osrm"
    };
  } catch (error) {
    console.warn(`Route lookup failed (${error.message}); using straight-line fallback`);
    value = straightLine(from, to);
  }

  cache.set(key, { at: Date.now(), value });
  return value;
}
