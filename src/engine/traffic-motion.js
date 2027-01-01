// Oriented rectangles are used for both traffic reservations and player contact.
export function footprintContact(a, b, padding = 0) {
  const afx = Math.sin(a.heading), afz = Math.cos(a.heading);
  const bfx = Math.sin(b.heading), bfz = Math.cos(b.heading);
  const arx = afz, arz = -afx, brx = bfz, brz = -bfx;
  const dx = a.x - b.x, dz = a.z - b.z;
  let depth = Infinity, nx = 0, nz = 0;
  for (const [x, z] of [[afx, afz], [arx, arz], [bfx, bfz], [brx, brz]]) {
    const d = dx * x + dz * z;
    const ra = a.halfLen * Math.abs(afx * x + afz * z) + a.halfW * Math.abs(arx * x + arz * z);
    const rb = b.halfLen * Math.abs(bfx * x + bfz * z) + b.halfW * Math.abs(brx * x + brz * z);
    const overlap = ra + rb + padding - Math.abs(d);
    if (overlap <= 0) return null;
    if (overlap < depth) { depth = overlap; nx = x * (d < 0 ? -1 : 1); nz = z * (d < 0 ? -1 : 1); }
  }
  return { depth, nx, nz };
}

export function trafficPose(map, cursor, widths, ahead = 0) {
  let { prev, from, to, next, distance } = cursor;
  const edge = (a, b) => {
    const p = map.nodes[a], q = map.nodes[b], length = Math.hypot(q.x - p.x, q.z - p.z);
    return { p, q, length, dx: (q.x - p.x) / length, dz: (q.z - p.z) / length };
  };
  let e = edge(from, to);
  distance += ahead;
  if (distance > e.length && next >= 0) {
    distance -= e.length; prev = from; from = to; to = next; next = -1;
    e = edge(from, to);
  }
  const d = Math.max(0, Math.min(e.length, distance));
  const width = (a, b) => widths.get(a < b ? a + ',' + b : b + ',' + a) || 7;
  const offsetFor = (a, b) => Math.min(2.4, width(a, b) / 4);
  let x = e.p.x + e.dx * d, z = e.p.z + e.dz * d, dx = e.dx, dz = e.dz;
  let offset = offsetFor(from, to);
  let corner = null, u = 0, cx = 0, cz = 0, ix = 0, iz = 0, ox = 0, oz = 0, radius = 0;
  if (prev >= 0) {
    const incoming = edge(prev, from);
    const r = Math.min(7, incoming.length * 0.27, e.length * 0.27);
    if (d < r && r > 0.01) {
      corner = true; u = 0.5 + d / (2 * r); cx = e.p.x; cz = e.p.z;
      ix = incoming.dx; iz = incoming.dz; ox = dx; oz = dz; radius = r;
      offset = offsetFor(prev, from) * (1 - u) + offset * u;
    }
  }
  if (!corner && next >= 0) {
    const outgoing = edge(to, next);
    const r = Math.min(7, e.length * 0.27, outgoing.length * 0.27);
    if (e.length - d < r && r > 0.01) {
      corner = true; u = (r - (e.length - d)) / (2 * r); cx = e.q.x; cz = e.q.z;
      ix = dx; iz = dz; ox = outgoing.dx; oz = outgoing.dz; radius = r;
      offset = offset * (1 - u) + offsetFor(to, next) * u;
    }
  }
  if (corner) {
    const v = 1 - u;
    x = cx + radius * (-ix * v * v + ox * u * u);
    z = cz + radius * (-iz * v * v + oz * u * u);
    dx = ix * v + ox * u; dz = iz * v + oz * u;
    const n = Math.hypot(dx, dz);
    if (n > 0.001) { dx /= n; dz /= n; } else { dx = e.dx; dz = e.dz; }
  }
  // Keep to the left of the centre line in Lahore.
  x -= dz * offset; z += dx * offset;
  const t = e.length ? d / e.length : 0;
  const y = (map.nodeHeights[from] || 0) * (1 - t) + (map.nodeHeights[to] || 0) * t;
  return { x, z, y: y + 0.04, heading: Math.atan2(dx, dz) };
}
