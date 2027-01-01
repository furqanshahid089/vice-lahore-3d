import * as THREE from 'three';
import { createContactMaterial } from './visual-surfaces.js';
import { roadsideClear, signalPlacement } from './roadside-placement.js';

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
  const poolCanvas = document.createElement('canvas'); poolCanvas.width = poolCanvas.height = 128;
  const poolCtx = poolCanvas.getContext('2d');
  const gradient = poolCtx.createRadialGradient(64, 64, 0, 64, 64, 64);
  gradient.addColorStop(0, 'rgba(255,207,133,0.65)');
  gradient.addColorStop(0.45, 'rgba(255,185,90,0.25)');
  gradient.addColorStop(1, 'rgba(255,170,70,0)');
  poolCtx.fillStyle = gradient; poolCtx.fillRect(0, 0, 128, 128);
  const poolMap = new THREE.CanvasTexture(poolCanvas); poolMap.colorSpace = THREE.SRGBColorSpace;
  const geometries = {
    box: new THREE.BoxGeometry(1, 1, 1),
    pole: new THREE.CylinderGeometry(0.09, 0.14, 1, 6),
    trunk: new THREE.CylinderGeometry(0.2, 0.28, 1, 6),
    crown: new THREE.IcosahedronGeometry(1, 1),
    bulb: new THREE.SphereGeometry(1, 6, 4),
    plane: new THREE.PlaneGeometry(1, 1),
    disc: new THREE.CylinderGeometry(1, 1, 1, 24),
    pool: new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2),
  };
  const materials = {
    metal: new THREE.MeshStandardMaterial({ color: 0x59636a, roughness: 0.65 }),
    paint: new THREE.MeshStandardMaterial({ color: 0xd7d2ba, roughness: 0.9 }),
    bark: new THREE.MeshStandardMaterial({ color: 0x71523a }),
    leaf: new THREE.MeshStandardMaterial({ color: 0x52774b, roughness: 1 }),
    leafLight: new THREE.MeshStandardMaterial({ color: 0x718b50, roughness: 1 }),
    contact: createContactMaterial(),
    curb: new THREE.MeshStandardMaterial({ color: 0xb1aa99 }),
    lamp: new THREE.MeshStandardMaterial({ color: 0xffe1aa, emissive: 0xffb95e }),
    black: new THREE.MeshStandardMaterial({ color: 0x24292b }),
    signal: new THREE.MeshBasicMaterial({ color: 0xffffff }),
    pool: new THREE.MeshBasicMaterial({ map: poolMap, transparent: true, opacity: 0,
      blending: THREE.AdditiveBlending, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2 }),
    reflection: new THREE.MeshBasicMaterial({ map: poolMap, transparent: true, opacity: 0,
      blending: THREE.AdditiveBlending, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2 }),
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
    materials[key] = new THREE.MeshStandardMaterial({ map: texture, emissiveMap: texture,
      emissive: 0xffffff, emissiveIntensity: 0, side: THREE.DoubleSide });
    signs.set(name, key); return key;
  }
  const position = new THREE.Vector3(), scale = new THREE.Vector3();
  function makeTile(tx, tz, size, map, segments, buildings = []) {
    const group = new THREE.Group(), batches = new Map(), signals = [], lamps = [], fixtures = [];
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
        const dx = s.b.x - s.a.x, dz = s.b.z - s.a.z, len = Math.hypot(dx, dz);
        if (h > 0.8 && len > 0.1 && inTile(x, z)) {
          const angle = Math.atan2(dx, dz), nx = dz / len, nz = -dx / len;
          for (const side of [-1, 1]) {
            const offset = side * (s.width / 2 + 1.5);
            add('box', 'metal', x + nx * offset, h + 0.65, z + nz * offset, 0.12, 0.18, len + 0.1, angle);
          }
        }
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
      if (!inTile(x, z) || hash(x, z, 1) > (s.width < 9 ? 0.075 : 0.32)) continue;
      const dx = s.b.x - s.a.x, dz = s.b.z - s.a.z, len = Math.hypot(dx, dz);
      if (len < 0.1) continue;
      const side = hash(x, z, 2) < 0.5 ? -1 : 1;
      const nx = dz / len * side, nz = -dx / len * side;
      const px = x + nx * (s.width / 2 + 1.1), pz = z + nz * (s.width / 2 + 1.1);
      if (!roadsideClear(px, pz, segments, s, buildings, fixtures)) continue;
      fixtures.push({ x: px, z: pz });
      const angle = Math.atan2(nx, nz);
      add('pole', 'metal', px, 3.1, pz, 1, 6.2, 1);
      add('box', 'metal', px - nx * 0.65, 6.15, pz - nz * 0.65, 0.16, 0.16, 1.5, angle);
      add('box', 'lamp', px - nx * 1.25, 6.05, pz - nz * 1.25, 0.45, 0.15, 0.85, angle);
      const lampX = px - nx * 1.25, lampZ = pz - nz * 1.25;
      lamps.push({ x: lampX, y: 6, z: lampZ });
      add('pool', 'pool', lampX, 0.085, lampZ, 12, 1, 12);
      add('pool', 'reflection', lampX - nx * 2.2, 0.078, lampZ - nz * 2.2, 1.8, 1, 9, angle);
      if (s.name && hash(x, z, 8) < 0.2) {
        const sign = signMaterial(s.name);
        if (sign) add('plane', sign, px - nx * 0.16, 3.2, pz - nz * 0.16, 2.8, 0.7, 1, angle + Math.PI);
      }
      if (s.kind === 'primary' && hash(x, z, 11) < 0.07) {
        const bx = px + nx * 2, bz = pz + nz * 2;
        add('box', 'metal', bx, 2.55, bz, 3.8, 0.18, 1.8, angle);
        add('box', 'metal', bx, 1.25, bz, 0.12, 2.5, 0.12);
        add('box', 'metal', bx + Math.cos(angle) * 1.6, 1.25, bz - Math.sin(angle) * 1.6, 0.12, 2.5, 0.12);
        add('box', 'black', bx, 0.55, bz, 2.6, 0.18, 0.6, angle);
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
        const own = segments.find(s => (s.ai === id && s.bi === other) || (s.bi === id && s.ai === other));
        const placement = signalPlacement(n, p, width, segments, own, buildings, fixtures);
        if (!placement) continue;
        const { x, z } = placement;
        fixtures.push({ x, z });
        add('pole', 'metal', x, 2.1, z, 0.8, 4.2, 0.8);
        add('box', 'black', x, 4.05, z, 0.52, 1.35, 0.42, angle);
        for (let lamp = 0; lamp < 3; lamp++) {
          add('bulb', 'signal', x + ux * 0.26, 4.45 - lamp * 0.4, z + uz * 0.26,
            0.15, 0.15, 0.15, 0, { id, from: other, lamp });
        }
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
        const green = signalIsGreen(s.id, s.from, map.nodes, elapsed);
        const n = map.nodes[s.id], a = map.nodes[s.from];
        const ew = Math.abs(n.x - a.x) > Math.abs(n.z - a.z);
        const phase = ((elapsed + (s.id % 7) * 2) % 36 + 36) % 36;
        const amber = ew ? phase >= 16 && phase < 18 : phase >= 34 && phase < 36;
        const color = s.lamp === 0 ? (!green && !amber ? 0xff4035 : 0x441d19)
          : s.lamp === 1 ? (amber ? 0xffbd38 : 0x44351b) : (green ? 0x31e676 : 0x173c29);
        s.mesh.setColorAt(s.index, new THREE.Color(color));
        s.mesh.instanceColor.needsUpdate = true;
      }
    }
    update(0);
    return { group, update, lamps, fixtures, dispose() { group.traverse(o => { if (o.isInstancedMesh) o.dispose(); }); } };
  }
  return { makeTile, updateNight(night, wetness = 0) {
    materials.lamp.emissiveIntensity = 0.08 + night * 3;
    materials.pool.opacity = night * 0.8;
    materials.pool.visible = night > 0.01;
    materials.reflection.opacity = night * wetness * 0.48;
    materials.reflection.visible = night * wetness > 0.01;
    for (const key of signs.values()) materials[key].emissiveIntensity = night * 0.55;
  } };
}
