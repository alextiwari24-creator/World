const EARTH_RADIUS_M = 6371000;
const METERS_PER_DEG_LAT = 111320;

export function normalizeAngle(deg: number): number {
  let a = deg % 360;
  if (a < 0) a += 360;
  return a;
}

export function shortestAngleDiff(fromDeg: number, toDeg: number): number {
  const diff = ((toDeg - fromDeg + 540) % 360) - 180;
  return diff;
}

export function moveLatLngByMeters(
  lat: number,
  lng: number,
  northMeters: number,
  eastMeters: number
): { lat: number; lng: number } {
  const dLat = northMeters / METERS_PER_DEG_LAT;
  const cosLat = Math.max(0.15, Math.cos((lat * Math.PI) / 180));
  const dLng = eastMeters / (METERS_PER_DEG_LAT * cosLat);
  return {
    lat: Math.max(-85, Math.min(85, lat + dLat)),
    lng: ((lng + dLng + 540) % 360) - 180,
  };
}

export function latLngToLocalMeters(
  originLat: number,
  originLng: number,
  targetLat: number,
  targetLng: number
): { x: number; z: number } {
  const cosLat = Math.max(0.15, Math.cos((originLat * Math.PI) / 180));
  const eastMeters = (targetLng - originLng) * METERS_PER_DEG_LAT * cosLat;
  const northMeters = (targetLat - originLat) * METERS_PER_DEG_LAT;
  return {
    x: eastMeters,
    z: -northMeters,
  };
}

export function haversineMeters(
  lat1: number,
  lng1: number,
  lat2: number,
  lng2: number
): number {
  const dLat = ((lat2 - lat1) * Math.PI) / 180;
  const dLng = ((lng2 - lng1) * Math.PI) / 180;
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos((lat1 * Math.PI) / 180) *
      Math.cos((lat2 * Math.PI) / 180) *
      Math.sin(dLng / 2) *
      Math.sin(dLng / 2);
  return EARTH_RADIUS_M * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

export function bearingDegrees(
  lat1: number,
  lng1: number,
  lat2: number,
  lng2: number
): number {
  const phi1 = (lat1 * Math.PI) / 180;
  const phi2 = (lat2 * Math.PI) / 180;
  const dLambda = ((lng2 - lng1) * Math.PI) / 180;
  const y = Math.sin(dLambda) * Math.cos(phi2);
  const x =
    Math.cos(phi1) * Math.sin(phi2) -
    Math.sin(phi1) * Math.cos(phi2) * Math.cos(dLambda);
  return normalizeAngle((Math.atan2(y, x) * 180) / Math.PI);
}
