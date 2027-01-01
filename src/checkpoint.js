export function readCheckpoint(value, mapMode, bounds) {
  if (!value || value.mapMode !== mapMode || !['onfoot', 'vehicle'].includes(value.mode)) return null;
  function point(p) {
    if (!p || !Number.isFinite(p.x) || !Number.isFinite(p.z)) return null;
    if (p.x < bounds.minX || p.x > bounds.maxX || p.z < bounds.minZ || p.z > bounds.maxZ) return null;
    return { x: p.x, z: p.z, y: Number.isFinite(p.y) ? Math.max(0, Math.min(8, p.y)) : 0,
      heading: Number.isFinite(p.heading) ? p.heading % (Math.PI * 2) : 0 };
  }
  const player = point(value.player), vehicle = point(value.vehicle);
  return player && vehicle ? { mode: value.mode, player, vehicle } : null;
}
