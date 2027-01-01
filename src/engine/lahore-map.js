// Map coordinates are metres east/south of the dataset origin.
// District pins are approximate centres; travel snaps them to the road network.
export const DISTRICTS = [
  ['Gulberg III', 31.5057, 74.3445, 'commercial'],
  ['Walled City', 31.5900, 74.3183, 'heritage'],
  ['Minar-e-Pakistan', 31.5925, 74.3095, 'heritage'],
  ['Shahdara', 31.6225, 74.3032, 'residential'],
  ['Shalimar Gardens', 31.5870, 74.3821, 'heritage'],
  ['Anarkali', 31.5680, 74.3080, 'commercial'],
  ['Railway Station', 31.5780, 74.3330, 'commercial'],
  ['Gaddafi Stadium', 31.5120, 74.3330, 'civic'],
  ['Liberty Market', 31.5100, 74.3420, 'commercial'],
  ['Kalma Chowk', 31.4950, 74.3500, 'commercial'],
  ['Lahore Cantonment', 31.5170, 74.3830, 'residential'],
  ['Allama Iqbal Airport', 31.5216, 74.4036, 'civic'],
  ['Harbanspura', 31.5750, 74.4300, 'residential'],
  ['Model Town', 31.4790, 74.3280, 'residential'],
  ['Garden Town', 31.4920, 74.3260, 'residential'],
  ['Faisal Town', 31.4750, 74.3070, 'residential'],
  ['Johar Town', 31.4632, 74.2939, 'commercial'],
  ['Allama Iqbal Town', 31.5111, 74.2839, 'residential'],
  ['Thokar Niaz Baig', 31.4809, 74.2383, 'commercial'],
  ['Wapda Town', 31.4369, 74.2700, 'residential'],
  ['DHA', 31.4700, 74.4070, 'residential'],
  ['Bahria Town', 31.3734, 74.1755, 'residential'],
  ['Samanabad', 31.53955, 74.3017, 'residential'],
  ['Ichhra', 31.52989, 74.31072, 'commercial'],
  ['Shadman', 31.54021, 74.32697, 'residential'],
  ['Green Town', 31.43206, 74.30747, 'residential'],
  ['Baghbanpura', 31.5845, 74.37667, 'residential'],
  ['Al-Faisal Town', 31.54893, 74.4044, 'residential'],
  ['Wagah railway station', 31.58994, 74.57651, 'civic'],
];

const WIDTH = { motorway: 22, trunk: 18, primary: 14, secondary: 11, tertiary: 9, residential: 7, unclassified: 7, living_street: 5 };
const CELL = 256;
const key = (x, z) => `${x},${z}`;
const dist = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);

class MinHeap {
  constructor() { this.items = []; }
  push(item) {
    const a = this.items; let i = a.length; a.push(item);
    while (i && a[(i - 1) >> 1][0] > item[0]) { a[i] = a[(i - 1) >> 1]; i = (i - 1) >> 1; }
    a[i] = item;
  }
  pop() {
    const a = this.items, root = a[0], last = a.pop();
    if (a.length) {
      let i = 0;
      while (i * 2 + 1 < a.length) {
        let c = i * 2 + 1;
        if (c + 1 < a.length && a[c + 1][0] < a[c][0]) c++;
        if (a[c][0] >= last[0]) break;
        a[i] = a[c]; i = c;
      }
      a[i] = last;
    }
    return root;
  }
}

export function createLahoreMap(data) {
  const nodes = data.nodes.map(([x, z]) => ({ x, z }));
  const adjacency = nodes.map(() => []);
  const driveAdjacency = nodes.map(() => []);
  const cells = new Map(), segments = [];
  function project(lat, lon) {
    return { x: (lon - data.origin.lon) * data.scaleX, z: (data.origin.lat - lat) * 111320 };
  }
  function indexSegment(s) {
    const i = segments.length; segments.push(s);
    for (let x = Math.floor(Math.min(s.a.x, s.b.x) / CELL); x <= Math.floor(Math.max(s.a.x, s.b.x) / CELL); x++)
      for (let z = Math.floor(Math.min(s.a.z, s.b.z) / CELL); z <= Math.floor(Math.max(s.a.z, s.b.z) / CELL); z++) {
        const k = key(x, z); if (!cells.has(k)) cells.set(k, []); cells.get(k).push(i);
      }
  }
  for (const [kind, name, direction, ids, tags = {}] of data.roads) {
    for (let i = 1; i < ids.length; i++) {
      const ai = ids[i - 1], bi = ids[i], a = nodes[ai], b = nodes[bi], length = dist(a, b);
      if (length < 0.1) continue;
      // Keep navigation connected in both directions for free-roam travel.
      adjacency[ai].push([bi, length]); adjacency[bi].push([ai, length]);
      if (direction !== -1) driveAdjacency[ai].push([bi, length]);
      if (direction !== 1) driveAdjacency[bi].push([ai, length]);
      const count = Math.ceil(length / 80);
      for (let j = 0; j < count; j++) {
        const lerp = t => ({ x: a.x + (b.x - a.x) * t, z: a.z + (b.z - a.z) * t });
        indexSegment({ a: lerp(j / count), b: lerp((j + 1) / count), ai, bi,
          width: WIDTH[kind] || 10, kind, name: data.names[name], direction, ...tags });
      }
    }
  }
  // Use the largest connected road component for destination pins and traffic.
  const seen = new Uint8Array(nodes.length);
  let component = [];
  for (let i = 0; i < nodes.length; i++) {
    if (seen[i] || !adjacency[i].length) continue;
    const stack = [i], group = []; seen[i] = 1;
    while (stack.length) {
      const n = stack.pop(); group.push(n);
      for (const [next] of adjacency[n]) if (!seen[next]) { seen[next] = 1; stack.push(next); }
    }
    if (group.length > component.length) component = group;
  }
  const connected = new Set(component);
  function nearby(x, z, radius = 100) {
    const ids = new Set();
    for (let cx = Math.floor((x - radius) / CELL); cx <= Math.floor((x + radius) / CELL); cx++)
      for (let cz = Math.floor((z - radius) / CELL); cz <= Math.floor((z + radius) / CELL); cz++)
        for (const id of cells.get(key(cx, cz)) || []) ids.add(id);
    return [...ids].map(i => segments[i]).filter(s =>
      Math.min(s.a.x, s.b.x) <= x + radius && Math.max(s.a.x, s.b.x) >= x - radius &&
      Math.min(s.a.z, s.b.z) <= z + radius && Math.max(s.a.z, s.b.z) >= z - radius);
  }
  function nearest(p, connectedOnly = false) {
    let best = null, bestD = Infinity;
    // Expand the search only when the point lies beyond mapped streets.
    for (const radius of [100, 400, 1600, 6400, 30000]) {
      for (const s of nearby(p.x, p.z, radius)) {
        if (connectedOnly && !connected.has(s.ai)) continue;
        const dx = s.b.x - s.a.x, dz = s.b.z - s.a.z;
        const t = Math.max(0, Math.min(1, ((p.x - s.a.x) * dx + (p.z - s.a.z) * dz) / (dx * dx + dz * dz)));
        const q = { x: s.a.x + t * dx, z: s.a.z + t * dz }, d = dist(p, q);
        if (d < bestD) { bestD = d; best = { ...q, distance: d, segment: s }; }
      }
      if (best && bestD <= radius) break;
    }
    return best;
  }
  function route(from, to) {
    const start = nearest(from, true), end = nearest(to, true);
    if (!start || !end) return [from];
    const ss = start.segment, es = end.segment;
    const along = (p, s) => {
      const a = nodes[s.ai], b = nodes[s.bi], dx = b.x - a.x, dz = b.z - a.z;
      return ((p.x - a.x) * dx + (p.z - a.z) * dz) / (dx * dx + dz * dz);
    };
    if (ss.ai === es.ai && ss.bi === es.bi) {
      const delta = along(end, ss) - along(start, ss);
      if ((delta >= 0 && ss.direction !== -1) || (delta <= 0 && ss.direction !== 1))
        return [from, start, end, to];
    }
    const starts = [], goals = [];
    if (ss.direction !== -1) starts.push(ss.bi);
    if (ss.direction !== 1) starts.push(ss.ai);
    if (es.direction !== -1) goals.push(es.ai);
    if (es.direction !== 1) goals.push(es.bi);
    const heap = new MinHeap(), costs = new Map(), prev = new Map(), done = new Set();
    for (const n of starts) {
      const cost = dist(start, nodes[n]);
      costs.set(n, cost); heap.push([cost + dist(nodes[n], end), n]);
    }
    let goal = -1, best = Infinity;
    while (heap.items.length) {
      const [estimate, n] = heap.pop();
      if (estimate >= best) break;
      if (done.has(n)) continue;
      done.add(n);
      if (goals.includes(n)) {
        const total = costs.get(n) + dist(nodes[n], end);
        if (total < best) { best = total; goal = n; }
      }
      for (const [next, length] of driveAdjacency[n]) {
        const cost = costs.get(n) + length;
        if (cost < (costs.get(next) ?? Infinity)) {
          costs.set(next, cost); prev.set(next, n);
          heap.push([cost + dist(nodes[next], end), next]);
        }
      }
    }
    if (goal < 0) return [from, start];
    const path = [];
    for (let n = goal; n !== undefined; n = prev.get(n)) path.push(nodes[n]);
    return [from, start, ...path.reverse(), end, to];
  }
  // Procedural local streets around district centres fill gaps in the major-road extract.
  const footprintBounds = data.buildings.map(([, , points]) => ({
    minX: Math.min(...points.map(p => p[0])), maxX: Math.max(...points.map(p => p[0])),
    minZ: Math.min(...points.map(p => p[1])), maxZ: Math.max(...points.map(p => p[1])),
  }));
  function crossesBuilding(a, b) {
    return footprintBounds.some(box => {
      let lo = 0, hi = 1;
      for (const [axis, min, max] of [['x', box.minX - 3, box.maxX + 3], ['z', box.minZ - 3, box.maxZ + 3]]) {
        const delta = b[axis] - a[axis];
        if (Math.abs(delta) < 0.0001) { if (a[axis] < min || a[axis] > max) return false; }
        else {
          const t1 = (min - a[axis]) / delta, t2 = (max - a[axis]) / delta;
          lo = Math.max(lo, Math.min(t1, t2)); hi = Math.min(hi, Math.max(t1, t2));
          if (lo > hi) return false;
        }
      }
      return true;
    });
  }
  function newNode(p) { const id = nodes.length; nodes.push(p); adjacency.push([]); driveAdjacency.push([]); return id; }
  function addLocal(ai, bi, name) {
    const a = nodes[ai], b = nodes[bi], length = dist(a, b);
    if (length < 0.1 || crossesBuilding(a, b)) return false;
    adjacency[ai].push([bi, length]); adjacency[bi].push([ai, length]);
    driveAdjacency[ai].push([bi, length]); driveAdjacency[bi].push([ai, length]);
    const count = Math.ceil(length / 80);
    for (let j = 0; j < count; j++) {
      const lerp = t => ({ x: a.x + (b.x - a.x) * t, z: a.z + (b.z - a.z) * t });
      indexSegment({ a: lerp(j / count), b: lerp((j + 1) / count), ai, bi,
        width: 7, kind: 'local', name: name + ' local street', direction: 0 });
    }
    return true;
  }
  const generated = [];
  for (const [name, lat, lon, type] of DISTRICTS) {
    const center = project(lat, lon);
    // The imported street extracts already cover these areas.
    if ((lat >= 31.495 && lat <= 31.518 && lon >= 74.33 && lon <= 74.36) ||
        (lat >= 31.455 && lat <= 31.485 && lon >= 74.39 && lon <= 74.42)) continue;
    if (generated.some(p => dist(p, center) < 800)) continue;
    const anchor = nearest(center, true);
    if (!anchor) continue;
    const spacing = type === 'heritage' ? 65 : 95;
    const angle = 0.22 + Math.sin(lat * 13 + lon * 7) * 0.45;
    const c = Math.cos(angle), s = Math.sin(angle), grid = [];
    for (let i = -3; i <= 3; i++) {
      const row = [];
      for (let j = -3; j <= 3; j++)
        row.push(newNode({ x: center.x + (i * c - j * s) * spacing, z: center.z + (i * s + j * c) * spacing }));
      grid.push(row);
    }
    for (let i = 0; i < 7; i++) for (let j = 0; j < 7; j++) {
      if (i < 6) addLocal(grid[i][j], grid[i + 1][j], name);
      if (j < 6) addLocal(grid[i][j], grid[i][j + 1], name);
    }
    const endpoints = [anchor.segment.ai, anchor.segment.bi].sort((a, b) => dist(nodes[a], center) - dist(nodes[b], center));
    let linked = false;
    for (const id of grid.flat().sort((a, b) => dist(nodes[a], center) - dist(nodes[b], center))) {
      for (const end of endpoints) if (addLocal(id, end, name)) { linked = true; break; }
      if (linked) break;
    }
    if (linked) generated.push(center);
  }
  const stack = component.length ? [component[0]] : [];
  connected.clear(); component = [];
  while (stack.length) {
    const n = stack.pop(); if (connected.has(n)) continue;
    connected.add(n); component.push(n);
    for (const [next] of adjacency[n]) if (!connected.has(next)) stack.push(next);
  }
  const districts = DISTRICTS.map(([name, lat, lon, type]) => {
    const center = project(lat, lon), road = nearest(center, true);
    return { name, lat, lon, type, x: road?.x ?? center.x, z: road?.z ?? center.z, center,
      distanceToRoad: road?.distance ?? Infinity };
  });
  const bounds = nodes.reduce((b, p) => ({
    minX: Math.min(b.minX, p.x), maxX: Math.max(b.maxX, p.x),
    minZ: Math.min(b.minZ, p.z), maxZ: Math.max(b.maxZ, p.z)
  }), { minX: Infinity, maxX: -Infinity, minZ: Infinity, maxZ: -Infinity });
  // Raise mapped bridge spans gradually from their ground-level approaches.
  const bridgeEdges = new Map(), groundNodes = new Set();
  for (const s of segments) {
    if (!s.bridge) { groundNodes.add(s.ai); groundNodes.add(s.bi); continue; }
    if (!bridgeEdges.has(s.ai)) bridgeEdges.set(s.ai, new Map());
    if (!bridgeEdges.has(s.bi)) bridgeEdges.set(s.bi, new Map());
    const length = dist(nodes[s.ai], nodes[s.bi]);
    bridgeEdges.get(s.ai).set(s.bi, length); bridgeEdges.get(s.bi).set(s.ai, length);
  }
  const distances = new Map(), heap = new MinHeap();
  for (const [id, edges] of bridgeEdges) if (groundNodes.has(id) || edges.size === 1) {
    distances.set(id, 0); heap.push([0, id]);
  }
  while (heap.items.length) {
    const [d, id] = heap.pop();
    if (d !== distances.get(id)) continue;
    for (const [next, length] of bridgeEdges.get(id) || []) if (d + length < (distances.get(next) ?? Infinity)) {
      distances.set(next, d + length); heap.push([d + length, next]);
    }
  }
  const nodeHeights = nodes.map((_, id) => Math.min(6, (distances.get(id) || 0) * 0.08));
  function heightAt(s, x, z) {
    if (!s.bridge) return 0;
    const a = nodes[s.ai], b = nodes[s.bi], dx = b.x - a.x, dz = b.z - a.z;
    const t = Math.max(0, Math.min(1, ((x - a.x) * dx + (z - a.z) * dz) / (dx * dx + dz * dz)));
    return nodeHeights[s.ai] + (nodeHeights[s.bi] - nodeHeights[s.ai]) * t;
  }
  return { nodes, segments, adjacency, driveAdjacency, component, districts, bounds, nearby, nearest, route, project, data, nodeHeights, heightAt };
}
