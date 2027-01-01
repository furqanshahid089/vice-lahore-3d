// Small, browser-independent helpers shared by the game and tests.
export const QUALITY = {
  low: { pixelRatio: 1, shadows: false, bloom: false, detailDistance: 75, shadowSize: 1024, clouds: 0, bloomStrength: 0 },
  medium: { pixelRatio: 1.5, shadows: true, bloom: true, detailDistance: 105, shadowSize: 1024, clouds: 0.65, bloomStrength: 0.13 },
  high: { pixelRatio: 2, shadows: true, bloom: true, detailDistance: 145, shadowSize: 2048, clouds: 1, bloomStrength: 0.18 },
  ultra: { pixelRatio: 2.25, shadows: true, bloom: true, detailDistance: 190, shadowSize: 4096, clouds: 1, bloomStrength: 0.22 },
};

export function loadProfile(storage) {
  const fallback = { quality: 'medium', route: true, rain: true, cash: 12450, completed: [] };
  try {
    const saved = JSON.parse(storage.getItem('vice-lahore-profile') || '{}');
    return {
      quality: Object.hasOwn(QUALITY, saved.quality) ? saved.quality : fallback.quality,
      route: typeof saved.route === 'boolean' ? saved.route : true,
      rain: typeof saved.rain === 'boolean' ? saved.rain : true,
      cash: Number.isFinite(saved.cash) && saved.cash >= 0 ? Math.floor(saved.cash) : fallback.cash,
      completed: Array.isArray(saved.completed) ? saved.completed.filter(x => typeof x === 'string') : [],
    };
  } catch { return fallback; }
}

export function saveProfile(storage, profile) {
  try { storage.setItem('vice-lahore-profile', JSON.stringify(profile)); return true; }
  catch { return false; }
}

export function buttonPressed(pad, index) {
  return Boolean(pad?.buttons?.[index]?.pressed);
}

// Ground-level streets. The elevated flyover is excluded until its ramps
// can be represented as separate graph edges.
export function getRoadRoute(from, to) {
  const distance = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
  const zs = [-148, -84, 0, 84, 148];
  const rows = [0, 112].map(x => zs.map(z => ({ x, z })));
  const edges = [];
  for (const row of rows) for (let i = 1; i < row.length; i++) edges.push([row[i - 1], row[i]]);
  for (const i of [1, 2, 3]) edges.push([rows[0][i], rows[1][i]]);
  function project(p) {
    let best;
    for (const [a, b] of edges) {
      const dx = b.x - a.x, dz = b.z - a.z;
      const t = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.z - a.z) * dz) / (dx * dx + dz * dz)));
      const point = { x: a.x + t * dx, z: a.z + t * dz };
      if (!best || distance(p, point) < best.d) best = { point, a, b, d: distance(p, point) };
    }
    return best;
  }
  const start = project(from), end = project(to);
  const nodes = [...rows.flat(), start.point, end.point];
  const links = [...edges, [start.point, start.a], [start.point, start.b], [end.point, end.a], [end.point, end.b]];
  if (start.a === end.a && start.b === end.b) links.push([start.point, end.point]);
  const costs = new Map([[start.point, 0]]), previous = new Map(), visited = new Set();
  while (visited.size < nodes.length) {
    const current = nodes.filter(n => !visited.has(n)).sort((a, b) => (costs.get(a) ?? Infinity) - (costs.get(b) ?? Infinity))[0];
    if (!current || !costs.has(current) || current === end.point) break;
    visited.add(current);
    for (const [a, b] of links) {
      const next = a === current ? b : b === current ? a : null;
      if (!next) continue;
      const cost = costs.get(current) + distance(current, next);
      if (cost < (costs.get(next) ?? Infinity)) { costs.set(next, cost); previous.set(next, current); }
    }
  }
  const path = [];
  for (let n = end.point; n; n = previous.get(n)) path.push(n);
  return [from, ...path.reverse(), to];
}
