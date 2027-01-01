/** Distances over the short range of a store visit. Points are {latitude, longitude} in degrees. */

const EARTH_RADIUS_M = 6371000;
const rad = degrees => (degrees * Math.PI) / 180;

export function validPoint(point) {
  return Boolean(point)
    && Number.isFinite(point.latitude) && Math.abs(point.latitude) <= 90
    && Number.isFinite(point.longitude) && Math.abs(point.longitude) <= 180;
}

/** Great-circle distance in meters. Throws on an invalid point. */
export function distanceM(a, b) {
  if (!validPoint(a) || !validPoint(b)) throw new TypeError('Distance requires two valid points.');
  const h = Math.sin(rad(b.latitude - a.latitude) / 2) ** 2
    + Math.cos(rad(a.latitude)) * Math.cos(rad(b.latitude)) * Math.sin(rad(b.longitude - a.longitude) / 2) ** 2;
  return 2 * EARTH_RADIUS_M * Math.asin(Math.sqrt(Math.min(1, h)));
}

/** A point on a flat plane around an origin, in meters. Accurate within a few hundred meters. */
function plane(point, origin) {
  return [
    rad(point.longitude - origin.longitude) * EARTH_RADIUS_M * Math.cos(rad(origin.latitude)),
    rad(point.latitude - origin.latitude) * EARTH_RADIUS_M,
  ];
}

function validRing(outline) {
  return Array.isArray(outline) && outline.length >= 3 && outline.every(validPoint);
}

/** True when the point lies inside a closed ring. The last edge closes back to the first vertex. */
export function pointInRing(point, outline) {
  if (!validPoint(point) || !validRing(outline)) return false;
  const [x, y] = plane(point, point);
  let inside = false;
  for (let i = 0, j = outline.length - 1; i < outline.length; j = i++) {
    const [xi, yi] = plane(outline[i], point);
    const [xj, yj] = plane(outline[j], point);
    if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

/** Meters from a point to a ring: 0 inside, otherwise the nearest edge. NaN when the ring is invalid. */
export function distanceToRingM(point, outline) {
  if (!validPoint(point) || !validRing(outline)) return NaN;
  if (pointInRing(point, outline)) return 0;
  const [x, y] = plane(point, point);
  let best = Infinity;
  for (let i = 0, j = outline.length - 1; i < outline.length; j = i++) {
    const [ax, ay] = plane(outline[j], point);
    const [bx, by] = plane(outline[i], point);
    const dx = bx - ax;
    const dy = by - ay;
    const length = dx * dx + dy * dy;
    const t = length === 0 ? 0 : Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / length));
    best = Math.min(best, Math.hypot(x - (ax + t * dx), y - (ay + t * dy)));
  }
  return best;
}

/** Area centroid of a ring, or null when invalid. Falls back to the vertex mean for a degenerate outline. */
export function ringCenter(outline) {
  if (!validRing(outline)) return null;
  const same = (a, b) => a.latitude === b.latitude && a.longitude === b.longitude;
  const vertices = outline.length > 3 && same(outline[0], outline[outline.length - 1]) ? outline.slice(0, -1) : outline;
  const sum = vertices.reduce((total, vertex) => ({ latitude: total.latitude + vertex.latitude, longitude: total.longitude + vertex.longitude }),
    { latitude: 0, longitude: 0 });
  const mean = { latitude: sum.latitude / vertices.length, longitude: sum.longitude / vertices.length };
  const points = vertices.map(vertex => plane(vertex, mean));
  let doubled = 0;
  let x = 0;
  let y = 0;
  for (let i = 0, j = points.length - 1; i < points.length; j = i++) {
    const cross = points[j][0] * points[i][1] - points[i][0] * points[j][1];
    doubled += cross;
    x += (points[j][0] + points[i][0]) * cross;
    y += (points[j][1] + points[i][1]) * cross;
  }
  if (doubled === 0) return mean;
  const degrees = 180 / Math.PI;
  return {
    latitude: mean.latitude + (y / (3 * doubled) / EARTH_RADIUS_M) * degrees,
    longitude: mean.longitude + (x / (3 * doubled) / EARTH_RADIUS_M / Math.cos(rad(mean.latitude))) * degrees,
  };
}

/** Farthest vertex of a ring from a center, in meters. 0 when either is invalid. */
export function ringExtentM(center, outline) {
  if (!validPoint(center) || !validRing(outline)) return 0;
  let best = 0;
  for (const vertex of outline) best = Math.max(best, distanceM(center, vertex));
  return best;
}
