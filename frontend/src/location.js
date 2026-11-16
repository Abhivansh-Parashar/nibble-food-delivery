const LOCATION_KEY = "nibble:location";
const COORDINATES_KEY = "nibble:coordinates";

export function getStoredLocation() {
  const value = localStorage.getItem(LOCATION_KEY) || "";
  if (/^-?\d+(?:\.\d+)?,\s*-?\d+(?:\.\d+)?$/.test(value)) {
    localStorage.removeItem(LOCATION_KEY);
    return "";
  }
  return value;
}

export function getStoredCoordinates() {
  try {
    const coordinates = JSON.parse(localStorage.getItem(COORDINATES_KEY) || "null");
    if (Number.isFinite(coordinates?.lat) && Number.isFinite(coordinates?.lng)) return coordinates;
  } catch {
    localStorage.removeItem(COORDINATES_KEY);
  }
  return null;
}

export async function getCityName({ latitude, longitude }) {
  const params = new URLSearchParams({
    format: "jsonv2",
    lat: latitude.toString(),
    lon: longitude.toString(),
    zoom: "10"
  });
  const response = await fetch(`https://nominatim.openstreetmap.org/reverse?${params}`, {
    headers: { "Accept-Language": "en" }
  });
  if (!response.ok) throw new Error("Unable to identify your city");
  const data = await response.json();
  const address = data.address || {};
  const city = address.city || address.town || address.village || address.municipality || address.county || address.state;
  if (!city) throw new Error("Your city could not be identified");
  return city;
}

export async function getCoordinatesForCity(city) {
  const params = new URLSearchParams({
    format: "jsonv2",
    q: city,
    limit: "1"
  });
  const response = await fetch(`https://nominatim.openstreetmap.org/search?${params}`, {
    headers: { "Accept-Language": "en" }
  });
  if (!response.ok) throw new Error("Unable to find that city");
  const [result] = await response.json();
  if (!result || !Number.isFinite(Number(result.lat)) || !Number.isFinite(Number(result.lon))) {
    throw new Error("City not found");
  }
  return { lat: Number(result.lat), lng: Number(result.lon) };
}

export function saveDetectedLocation(city, { latitude, longitude }) {
  localStorage.setItem(LOCATION_KEY, city);
  localStorage.setItem(COORDINATES_KEY, JSON.stringify({ lat: latitude, lng: longitude }));
  window.dispatchEvent(new CustomEvent("nibble:location-changed"));
}
