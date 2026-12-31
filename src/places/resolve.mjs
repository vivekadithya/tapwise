function validCoordinates(point) {
  return point && Number.isFinite(point.latitude) && Math.abs(point.latitude) <= 90
    && Number.isFinite(point.longitude) && Math.abs(point.longitude) <= 180;
}

export function resolveStore(query = {}, branches = []) {
  const q = query ?? {};

  const norm = (s) =>
    String(s ?? '')
      .normalize('NFD')
      .replace(/\p{M}/gu, '')
      .toLowerCase()
      .replace(/\s+/g, ' ')
      .trim();

  const text = norm(q.text);
  const category = norm(q.category);
  const pos = q.position;
  const hasPos =
    validCoordinates(pos);
  const accuracy = hasPos && Number.isFinite(pos.accuracy) ? Math.max(0, pos.accuracy) : 0;

  const searchFields = (b) =>
    [b.label, b.merchantId, b.address, ...(Array.isArray(b.aliases) ? b.aliases : [])]
      .map(norm);

  let candidates = branches.filter((b) => {
    if (category && norm(b.category) !== category) return false;
    if (!text) return true;
    return searchFields(b).some((f) => f.includes(text));
  });

  if (hasPos) {
    const R = 6371000;
    const rad = (d) => (d * Math.PI) / 180;
    const maxDist = Math.max(150, accuracy);
    candidates = candidates
      .map((b) => {
        if (!validCoordinates(b.coordinates)) return null;
        const dLat = rad(b.coordinates.latitude - pos.latitude);
        const dLon = rad(b.coordinates.longitude - pos.longitude);
        const a =
          Math.sin(dLat / 2) ** 2 +
          Math.cos(rad(pos.latitude)) *
            Math.cos(rad(b.coordinates.latitude)) *
            Math.sin(dLon / 2) ** 2;
        return { b, d: 2 * R * Math.asin(Math.sqrt(Math.min(1, a))) };
      })
      .filter((x) => x && x.d <= maxDist)
      .sort((x, y) => x.d - y.d || String(x.b.storeId).localeCompare(String(y.b.storeId)))
      .map((x) => x.b);
  } else {
    candidates.sort(
      (a, b) =>
        norm(a.label).localeCompare(norm(b.label)) ||
        String(a.storeId).localeCompare(String(b.storeId))
    );
  }

  if (candidates.length === 0) return { status: 'none', branches: [] };
  if (candidates.length === 1 && !candidates[0].nested) return { status: 'match', branches: candidates };
  return { status: 'choice', branches: candidates };
}
