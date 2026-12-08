/** Numeric helpers used by the engine. All engine output is rounded to 2 dp. */

export function round2(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

export function isFiniteNumber(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value);
}

export function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

/** Litres of fuel a distance should consume, given a vehicle's expected mileage. */
export function expectedLitresFor(distanceKm: number, mileageKmpl: number): number | null {
  if (!isFiniteNumber(distanceKm) || !isFiniteNumber(mileageKmpl)) return null;
  if (distanceKm <= 0 || mileageKmpl <= 0) return null;
  return round2(distanceKm / mileageKmpl);
}

export function kilometresPerLitre(distanceKm: number, litres: number): number | null {
  if (!isFiniteNumber(distanceKm) || !isFiniteNumber(litres)) return null;
  if (distanceKm <= 0 || litres <= 0) return null;
  return round2(distanceKm / litres);
}

/** Great-circle distance in kilometres. */
export function haversineKm(
  a: { lat: number; lng: number },
  b: { lat: number; lng: number },
): number {
  const R = 6371.0088;
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(b.lat - a.lat);
  const dLng = toRad(b.lng - a.lng);
  const lat1 = toRad(a.lat);
  const lat2 = toRad(b.lat);
  const h =
    Math.sin(dLat / 2) ** 2 + Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)));
}
