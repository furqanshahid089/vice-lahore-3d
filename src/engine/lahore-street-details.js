import * as THREE from 'three';

const hash = (x, z, salt = 0) => {
  const n = Math.sin(x * 127.1 + z * 311.7 + salt * 74.7) * 43758.5453;
  return n - Math.floor(n);
};

// Opposing approaches share a phase. A short all-red interval clears the junction.
export function signalIsGreen(nodeId, from, nodes, elapsed) {
  const node = nodes[nodeId], approach = nodes[from];
  if (!node || !approach) return true;
  const eastWest = Math.abs(node.x - approach.x) > Math.abs(node.z - approach.z);
  const phase = ((elapsed + (nodeId % 7) * 2) % 36 + 36) % 36;
  return eastWest ? phase < 16 : phase >= 18 && phase < 34;
}

export function findRoundaboutIslands(map) {
  const links = new Map();
  for (const s of map.segments) if (s.roundabout) {
    if (!links.has(s.ai)) links.set(s.ai, new Set());
    if (!links.has(s.bi)) links.set(s.bi, new Set());
    links.get(s.ai).add(s.bi); links.get(s.bi).add(s.ai);
  }
  const seen = new Set(), islands = [];
  for (const start of links.keys()) {
    if (seen.has(start)) continue;
    const stack = [start], points = [];
    while (stack.length) {
      const id = stack.pop(); if (seen.has(id)) continue;
      seen.add(id); points.push(map.nodes[id]);
      for (const next of links.get(id)) if (!seen.has(next)) stack.push(next);
    }
    if (points.length < 4) continue;
    const x = (Math.min(...points.map(p => p.x)) + Math.max(...points.map(p => p.x))) / 2;
    const z = (Math.min(...points.map(p => p.z)) + Math.max(...points.map(p => p.z))) / 2;
    let radius = 40;
    for (const s of map.nearby(x, z, 80)) {
      const dx = s.b.x - s.a.x, dz = s.b.z - s.a.z;
      const t = Math.max(0, Math.min(1, ((x - s.a.x) * dx + (z - s.a.z) * dz) / (dx * dx + dz * dz)));
      radius = Math.min(radius, Math.hypot(x - s.a.x - t * dx, z - s.a.z - t * dz) - s.width / 2 - 0.5);
    }
    if (radius >= 3) islands.push({ x, z, radius });
  }
  return islands;
}

export function createCityDetails() {
  const geometries = {
    box: new THREE.BoxGeometry(1, 1, 1),
    pole: new THREE.CylinderGeometry(0.09, 0.14, 1, 6),
    trunk: new THREE.CylinderGeometry(0.2, 0.28, 1, 6),
    crown: new THREE.IcosahedronGeometry(1, 1),
    bulb: new THREE.SphereGeometry(1, 6, 4),
    plane: new THREE.PlaneGeometry(1, 1),
    disc: new THREE.CylinderGeometry(1, 1, 1, 24),
  };
  const materials = {
    metal: new THREE.MeshStandardMaterial({ color: 0x59636a, roughness: 0.65 }),
    paint: new THREE.MeshStandardMaterial({ color: 0xd7d2ba, roughness: 0.9 }),
    bark: new THREE.MeshStandardMaterial({ color: 0x71523a }),
    leaf: new THREE.MeshStandardMaterial({ color: 0x52774b, flatShading: true }),
    curb: new THREE.MeshStandardMaterial({ color: 0xb1aa99 }),
    lamp: new THREE.MeshStandardMaterial({ color: 0xffe1aa, emissive: 0xffb95e }),
    black: new THREE.MeshStandardMaterial({ color: 0x24292b }),
    signal: new THREE.MeshBasicMaterial({ color: 0xffffff }),
  };
  const matrix = new THREE.Matrix4(), rotation = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0);
  const signs = new Map();
  function signMaterial(name) {
    if (signs.has(name)) return signs.get(name);
    if (signs.size >= 64) return null;
    const canvas = document.createElement('canvas'); canvas.width = 256; canvas.height = 64;
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#17644f'; ctx.fillRect(0, 0, 256, 64);
    ctx.strokeStyle = '#e4eadb'; ctx.lineWidth = 3; ctx.strokeRect(3, 3, 250, 58);
    ctx.font = 'bold 21px sans-serif'; ctx.fillStyle = '#ffffff'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText(name, 128, 32, 238);
    const texture = new THREE.CanvasTexture(canvas); texture.colorSpace = THREE.SRGBColorSpace;
    const key = 'sign' + signs.size;
    materials[key] = new THREE.MeshStandardMaterial({ map: texture, side: THREE.DoubleSide });
    signs.set(name, key); return key;
  }
  const position = new THREE.Vector3(), scale = new THREE.Vector3();
  function makeTile(tx, tz, size, map, segments) {
    const group = new THREE.Group(), batches = new Map(), signals = [];
    function add(geometry, material, x, y, z, w, h, d, angle = 0, signal = null) {
      const key = geometry + ':' + material;
      if (!batches.has(key)) batches.set(key, []);
      position.set(x, y, z); scale.set(w, h, d); rotation.setFromAxisAngle(up, angle);
      matrix.compose(position, rotation, scale);
      batches.get(key).push({ matrix: matrix.clone(), signal });
    }
    const inTile = (x, z) => Math.floor(x / size) === tx && Math.floor(z / size) === tz;
    for (const island of map.roundabouts || []) if (inTile(island.x, island.z)) {
      add('disc', 'curb', island.x, 0.17, island.z, island.radius, 0.34, island.radius);
      add('disc', 'leaf', island.x, 0.36, island.z, island.radius - 0.6, 0.12, island.radius - 0.6);
      add('crown', 'leaf', island.x, 0.8, island.z, island.radius * 0.35, 0.7, island.radius * 0.35);
    }
    const junctions = new Map();
    for (const s of segments) {
      for (const id of [s.ai, s.bi]) {
        const n = map.nodes[id];
        if (!s.bridge && !map.roundaboutNodes?.has(id) && n && inTile(n.x, n.z) && map.adjacency[id].length >= 3) {
          if (!junctions.has(id)) junctions.set(id, new Map());
          const other = id === s.ai ? s.bi : s.ai;
          junctions.get(id).set(other, s.width);
        }
      }
      const x = (s.a.x + s.b.x) / 2, z = (s.a.z + s.b.z) / 2;
      if (s.bridge) {
        const h = map.heightAt(s, x, z);
        const belowRoad = segments.some(g => {
          if (g.bridge) return false;
          const dx = g.b.x - g.a.x, dz = g.b.z - g.a.z;
          const t = Math.max(0, Math.min(1, ((x - g.a.x) * dx + (z - g.a.z) * dz) / (dx * dx + dz * dz)));
          return Math.hypot(x - g.a.x - t * dx, z - g.a.z - t * dz) < g.width / 2 + 2;
        });
        if (inTile(x, z) && h > 2 && !belowRoad && hash(x, z, 7) < 0.25)
          add('pole', 'metal', x, h / 2 - 0.35, z, 8, h - 0.7, 8);
        continue;
      }
      if (!inTile(x, z) || s.width < 9 || hash(x, z, 1) > 0.32) continue;
      const dx = s.b.x - s.a.x, dz = s.b.z - s.a.z, len = Math.hypot(dx, dz);
      if (len < 0.1) continue;
      const side = hash(x, z, 2) < 0.5 ? -1 : 1;
      const nx = dz / len * side, nz = -dx / len * side;
      const px = x + nx * (s.width / 2 + 1.1), pz = z + nz * (s.width / 2 + 1.1);
      const angle = Math.atan2(nx, nz);
      add('pole', 'metal', px, 3.1, pz, 1, 6.2, 1);
      add('box', 'metal', px - nx * 0.65, 6.15, pz - nz * 0.65, 0.16, 0.16, 1.5, angle);
      add('box', 'lamp', px - nx * 1.25, 6.05, pz - nz * 1.25, 0.45, 0.15, 0.85, angle);
      if (s.name && hash(x, z, 8) < 0.2) {
        const sign = signMaterial(s.name);
        if (sign) add('plane', sign, px - nx * 0.16, 3.2, pz - nz * 0.16, 2.8, 0.7, 1, angle + Math.PI);
      }
      if (hash(x, z, 3) < 0.55) {
        const treeX = x - nx * (s.width / 2 + 1.4), treeZ = z - nz * (s.width / 2 + 1.4);
        add('trunk', 'bark', treeX, 1.7, treeZ, 1, 3.4, 1);
        add('crown', 'leaf', treeX, 4.1, treeZ, 2.1, 2.4, 2.1);
      }
    }
    for (const [id, approaches] of junctions) {
      const n = map.nodes[id];
      for (const [other, width] of approaches) {
        const p = map.nodes[other], dx = p.x - n.x, dz = p.z - n.z, len = Math.hypot(dx, dz);
        if (len < 13 || width < 9) continue;
        const ux = dx / len, uz = dz / len, angle = Math.atan2(ux, uz);
        for (let d = -width / 2 + 1; d < width / 2 - 0.5; d += 1.25) {
          add('box', 'paint', n.x + ux * 7 + uz * d, 0.055, n.z + uz * 7 - ux * d, 0.55, 0.025, 2.6, angle);
        }
        const x = n.x + ux * 6 + uz * (width / 2 + 1), z = n.z + uz * 6 - ux * (width / 2 + 1);
        add('pole', 'metal', x, 2.1, z, 0.8, 4.2, 0.8);
        add('box', 'black', x, 4.1, z, 0.48, 1.05, 0.42, angle);
        add('bulb', 'signal', x + ux * 0.25, 4.1, z + uz * 0.25, 0.16, 0.16, 0.16, 0, { id, from: other });
      }
    }
    for (const [key, entries] of batches) {
      const [g, m] = key.split(':');
      const mesh = new THREE.InstancedMesh(geometries[g], materials[m], entries.length);
      entries.forEach((entry, i) => {
        mesh.setMatrixAt(i, entry.matrix);
        if (entry.signal) signals.push({ mesh, index: i, ...entry.signal });
      });
      mesh.receiveShadow = true; group.add(mesh);
    }
    let lastPhase = -1;
    function update(elapsed) {
      const phase = Math.floor(elapsed * 2);
      if (phase === lastPhase) return;
      lastPhase = phase;
      for (const s of signals) {
        s.mesh.setColorAt(s.index, new THREE.Color(signalIsGreen(s.id, s.from, map.nodes, elapsed) ? 0x31e676 : 0xff4035));
        s.mesh.instanceColor.needsUpdate = true;
      }
    }
    update(0);
    return { group, update, dispose() { group.traverse(o => { if (o.isInstancedMesh) o.dispose(); }); } };
  }
  return { makeTile, updateNight(night) { materials.lamp.emissiveIntensity = 0.08 + night * 2; } };
}
