import * as THREE from 'three';

// Stylized landmarks are placed near their approximate geographic centres.
export const LANDMARKS = [
  ['Minar-e-Pakistan', 31.5925, 74.3095, 'tower', 17],
  ['Lahore Fort', 31.58838, 74.3154, 'fort', 30],
  ['Badshahi Mosque', 31.5880, 74.3135, 'domes', 23],
  ['Shalimar Gardens', 31.5870, 74.3821, 'garden', 24],
  ['Gaddafi Stadium', 31.5120, 74.3330, 'stadium', 35],
  ['Airport Terminal', 31.5216, 74.4036, 'terminal', 32],
];

export function locateLandmarks(map, footprints) {
  return LANDMARKS.map(([name, lat, lon, type, radius]) => {
    const center = map.project(lat, lon);
    for (let i = 0; i < 180; i++) {
      const r = Math.sqrt(i) * 11, angle = i * 2.39996;
      const x = center.x + Math.cos(angle) * r, z = center.z + Math.sin(angle) * r;
      const road = map.nearby(x, z, radius + 25).some(s => {
        const dx = s.b.x - s.a.x, dz = s.b.z - s.a.z;
        const t = Math.max(0, Math.min(1, ((x - s.a.x) * dx + (z - s.a.z) * dz) / (dx * dx + dz * dz)));
        return Math.hypot(x - s.a.x - t * dx, z - s.a.z - t * dz) < radius + s.width / 2 + 2;
      });
      const building = footprints.some(b => x + radius > b.minX && x - radius < b.maxX &&
        z + radius > b.minZ && z - radius < b.maxZ);
      if (!road && !building) return { name, x, z, type, radius };
    }
    return null;
  }).filter(Boolean);
}

export function buildLandmark(site) {
  const group = new THREE.Group(), geometries = [], materials = [];
  group.position.set(site.x, 0, site.z);
  function material(color) { const m = new THREE.MeshStandardMaterial({ color, roughness: 0.85 }); materials.push(m); return m; }
  const brick = material(0xb97852), cream = material(0xe4d2ad), green = material(0x46815a), roof = material(0xb4b8b0);
  const window = material(0x35444b);
  window.emissive.setHex(0xffb96d);
  const lamp = material(0xffe1a4); lamp.emissive.setHex(0xffb45e);
  function mesh(geometry, mat, x, y, z) {
    geometries.push(geometry);
    const m = new THREE.Mesh(geometry, mat); m.position.set(x, y, z);
    m.castShadow = true; m.receiveShadow = true; group.add(m); return m;
  }
  const box = (w, h, d, x, y, z, m) => mesh(new THREE.BoxGeometry(w, h, d), m, x, y, z);
  const cone = (a, b, h, x, y, z, m) => mesh(new THREE.CylinderGeometry(a, b, h, 12), m, x, y, z);
  function dome(x, y, z, r) {
    mesh(new THREE.SphereGeometry(r, 16, 10, 0, Math.PI * 2, 0, Math.PI / 2), cream, x, y, z);
  }
  function arch(x, y, z, r) {
    box(r * 2, r * 1.5, 0.12, x, y + r * 0.75, z, window);
    const ring = mesh(new THREE.TorusGeometry(r, 0.22, 6, 16, Math.PI), cream, x, y + r * 1.5, z + 0.1);
    box(0.35, r * 1.5, 0.32, x - r, y + r * 0.75, z + 0.1, cream);
    box(0.35, r * 1.5, 0.32, x + r, y + r * 0.75, z + 0.1, cream);
    return ring;
  }
  if (site.type === 'tower') {
    cone(8, 10, 2, 0, 1, 0, brick); cone(5, 7, 3, 0, 3.5, 0, cream);
    cone(1.1, 3.7, 28, 0, 19, 0, cream);
    for (const y of [10, 18, 26, 33]) cone(3.3, 3.5, 0.7, 0, y, 0, brick);
    cone(0.15, 1.2, 4, 0, 35, 0, cream);
    for (const y of [11, 19, 27]) for (let i = 0; i < 8; i++) {
      const a = i * Math.PI / 4, r = 3.1 - y * 0.045;
      box(0.36, 2.1, 0.36, Math.cos(a) * r, y, Math.sin(a) * r, cream);
    }
  } else if (site.type === 'fort') {
    box(40, 0.4, 30, 0, 0.2, 0, cream);
    for (const x of [-19, 19]) box(2.3, 8, 30, x, 4, 0, brick);
    box(40, 8, 2.3, 0, 4, -14, brick);
    for (const x of [-13, 13]) box(14, 8, 2.3, x, 4, 14, brick);
    box(12, 2, 2.3, 0, 7, 14, brick);
    for (const x of [-18, 18]) for (const z of [-13, 13]) cone(2.5, 3, 11, x, 5.5, z, brick);
    for (const x of [-15, -9, 9, 15]) arch(x, 1.2, 15.2, 1.6);
  } else if (site.type === 'domes') {
    box(34, 8, 17, 0, 4, 0, brick);
    for (const x of [-10, 0, 10]) dome(x, 8, 0, x === 0 ? 5 : 3.8);
    for (const x of [-16, 16]) for (const z of [-7, 7]) {
      cone(0.9, 1.4, 17, x, 8.5, z, cream); dome(x, 17, z, 1.1);
    }
    for (const x of [-11, -5.5, 0, 5.5, 11]) arch(x, 0.6, 8.65, 1.6);
  } else if (site.type === 'stadium') {
    const ring = mesh(new THREE.TorusGeometry(24, 4, 8, 40), cream, 0, 4, 0);
    ring.rotation.x = Math.PI / 2; ring.scale.y = 0.76;
    const field = cone(19, 19, 0.4, 0, 0.2, 0, green); field.scale.z = 0.75;
    for (const x of [-23, 23]) for (const z of [-13, 13]) {
      cone(0.2, 0.4, 20, x, 10, z, roof); box(4, 1.6, 1, x, 20, z, cream);
    }
  } else if (site.type === 'garden') {
    box(38, 0.3, 38, 0, 0.15, 0, green);
    box(4, 0.1, 38, 0, 0.34, 0, cream); box(38, 0.1, 4, 0, 0.34, 0, cream);
    box(8, 5, 8, 0, 2.5, 0, brick); dome(0, 5, 0, 3.8);
    for (const x of [-11, 11]) for (const z of [-11, 11]) box(9, 0.12, 9, x, 0.35, z, green);
  } else {
    box(48, 9, 18, 0, 4.5, 0, cream); box(50, 0.7, 20, 0, 9.3, 0, roof);
    for (let x = -20; x <= 20; x += 4) box(2.8, 4, 0.15, x, 5.5, 9.05, roof);
  }
  for (const x of [-site.radius * 0.65, site.radius * 0.65])
    box(0.7, 0.28, 0.7, x, 0.22, site.radius * 0.65, lamp);
  return { group, updateNight(night) {
    window.emissiveIntensity = night * 1.25; lamp.emissiveIntensity = 0.1 + night * 3;
  }, dispose() { geometries.forEach(g => g.dispose()); materials.forEach(m => m.dispose()); } };
}
