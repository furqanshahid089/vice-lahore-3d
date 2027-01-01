export function distanceToRoad(x, z, road) {
  const dx = road.b.x - road.a.x, dz = road.b.z - road.a.z, l2 = dx * dx + dz * dz;
  const t = l2 ? Math.max(0, Math.min(1, ((x - road.a.x) * dx + (z - road.a.z) * dz) / l2)) : 0;
  return Math.hypot(x - road.a.x - t * dx, z - road.a.z - t * dz);
}

export function roadsideClear(x, z, roads, own, boxes = [], fixtures = []) {
  for (const road of roads) {
    if (road.bridge) continue;
    const margin = road === own ? 0.35 : 1.1;
    if (distanceToRoad(x, z, road) < road.width / 2 + margin) return false;
  }
  for (const b of boxes) {
    const dx = Math.max(b.minX - x, 0, x - b.maxX), dz = Math.max(b.minZ - z, 0, z - b.maxZ);
    if (Math.hypot(dx, dz) < 0.8) return false;
  }
  return !fixtures.some(p => Math.hypot(p.x - x, p.z - z) < 2.2);
}

export function signalPlacement(node, approach, width, roads, own, boxes, fixtures) {
  const dx = approach.x - node.x, dz = approach.z - node.z, len = Math.hypot(dx, dz);
  if (len < 10) return null;
  const ux = dx / len, uz = dz / len;
  for (const d of [8, 11, 14, 17]) {
    if (d > len - 2) continue;
    const x = node.x + ux * d + uz * (width / 2 + 1.1);
    const z = node.z + uz * d - ux * (width / 2 + 1.1);
    if (roadsideClear(x, z, roads, own, boxes, fixtures)) return { x, z, ux, uz };
  }
  return null;
}
