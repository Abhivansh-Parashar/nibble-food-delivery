const EARTH_RADIUS = 6371000;
const toRadians = (value) => (value * Math.PI) / 180;

export function haversineMeters([lng1, lat1], [lng2, lat2]) {
  const dLat = toRadians(lat2 - lat1);
  const dLng = toRadians(lng2 - lng1);
  const a = Math.sin(dLat / 2) ** 2
    + Math.cos(toRadians(lat1)) * Math.cos(toRadians(lat2)) * Math.sin(dLng / 2) ** 2;
  return 2 * EARTH_RADIUS * Math.asin(Math.sqrt(a));
}

export function routeLengthMeters(coordinates = []) {
  let total = 0;
  for (let index = 1; index < coordinates.length; index += 1) {
    total += haversineMeters(coordinates[index - 1], coordinates[index]);
  }
  return total;
}

/**
 * Point a fraction `progress` (0-1) along a [lng, lat] polyline, plus the
 * portion of the line travelled so far. Mirrors how far the rider "really"
 * is along the road instead of jumping straight to the destination.
 */
export function sliceRoute(coordinates = [], progress = 0) {
  if (!coordinates.length) return { point: null, traveled: [] };
  if (coordinates.length === 1) return { point: coordinates[0], traveled: coordinates };

  const clamped = Math.min(1, Math.max(0, progress));
  const segments = [];
  let total = 0;
  for (let index = 1; index < coordinates.length; index += 1) {
    const length = haversineMeters(coordinates[index - 1], coordinates[index]);
    segments.push(length);
    total += length;
  }
  if (total === 0) return { point: coordinates[0], traveled: [coordinates[0]] };

  const target = total * clamped;
  const traveled = [coordinates[0]];
  let covered = 0;
  for (let index = 0; index < segments.length; index += 1) {
    const length = segments[index];
    if (covered + length >= target) {
      const ratio = length === 0 ? 0 : (target - covered) / length;
      const [lng1, lat1] = coordinates[index];
      const [lng2, lat2] = coordinates[index + 1];
      traveled.push([lng1 + (lng2 - lng1) * ratio, lat1 + (lat2 - lat1) * ratio]);
      return { point: traveled.at(-1), traveled };
    }
    covered += length;
    traveled.push(coordinates[index + 1]);
  }
  return { point: coordinates.at(-1), traveled };
}

export function formatEta(seconds) {
  const mins = Math.max(0, Math.ceil(seconds / 60));
  if (mins <= 1) return "Under a minute";
  return `${mins} mins`;
}

export function formatDistance(meters) {
  if (meters < 950) return `${Math.round(meters / 10) * 10} m`;
  return `${(meters / 1000).toFixed(meters < 9500 ? 1 : 0)} km`;
}
