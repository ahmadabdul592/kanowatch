// Approximate centroids of the metropolitan local government areas of Kano.
// Used for area labels on the public map and for area statistics.
export const AREAS = [
  { name: 'Kano Municipal', lat: 12.0022, lng: 8.5167 },
  { name: 'Fagge', lat: 12.0105, lng: 8.529 },
  { name: 'Dala', lat: 12.019, lng: 8.505 },
  { name: 'Gwale', lat: 11.9965, lng: 8.494 },
  { name: 'Tarauni', lat: 11.9745, lng: 8.523 },
  { name: 'Nassarawa', lat: 11.993, lng: 8.553 },
  { name: 'Sabon Gari', lat: 12.0065, lng: 8.5235 },
  { name: 'Ungogo', lat: 12.08, lng: 8.53 },
  { name: 'Kumbotso', lat: 11.91, lng: 8.53 },
];

const EARTH_RADIUS_M = 6371000;

/** Great-circle distance in metres. */
export function distanceMetres(lat1, lng1, lat2, lng2) {
  const toRad = (value) => (value * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
  return 2 * EARTH_RADIUS_M * Math.asin(Math.min(1, Math.sqrt(a)));
}

/** Name of the nearest metropolitan area, or 'Other area' when far outside. */
export function nearestArea(lat, lng) {
  let best = null;
  for (const area of AREAS) {
    const metres = distanceMetres(lat, lng, area.lat, area.lng);
    if (!best || metres < best.metres) best = { name: area.name, metres };
  }
  if (!best) return 'Unknown area';
  return best.metres <= 12000 ? best.name : 'Other area';
}
