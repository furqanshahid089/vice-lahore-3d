import * as THREE from 'three';

export function createCityParking() {
  const box = new THREE.BoxGeometry(1, 1, 1);
  const materials = [
    new THREE.MeshStandardMaterial({ color: 0x547e8c, roughness: 0.4 }),
    new THREE.MeshStandardMaterial({ color: 0xb59b78, roughness: 0.4 }),
    new THREE.MeshStandardMaterial({ color: 0x923e39, roughness: 0.4 }),
    new THREE.MeshStandardMaterial({ color: 0x263d48, roughness: 0.2 }),
    new THREE.MeshStandardMaterial({ color: 0xccc7ae }),
  ];
  return function makeParking(tx, tz, size, segments) {
    const group = new THREE.Group(), batches = materials.map(() => []), colliders = [];
    const matrix = new THREE.Matrix4(), q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0);
    function add(type, x, y, z, w, h, d, angle) {
      q.setFromAxisAngle(up, angle);
      batches[type].push(matrix.compose(new THREE.Vector3(x, y, z), q, new THREE.Vector3(w, h, d)).clone());
    }
    for (const s of segments) {
      if (s.bridge || s.roundabout || !['residential', 'tertiary', 'local'].includes(s.kind)) continue;
      const x = (s.a.x + s.b.x) / 2, z = (s.a.z + s.b.z) / 2;
      if (Math.floor(x / size) !== tx || Math.floor(z / size) !== tz) continue;
      const hash = Math.sin(x * 12.9898 + z * 78.233) * 43758.5453;
      const seed = hash - Math.floor(hash);
      const dx = s.b.x - s.a.x, dz = s.b.z - s.a.z, len = Math.hypot(dx, dz);
      if (seed > 0.08 || len < 12) continue;
      const ux = dx / len, uz = dz / len, angle = Math.atan2(ux, uz);
      const px = x + uz * (s.width / 2 - 0.85), pz = z - ux * (s.width / 2 - 0.85);
      add(Math.floor(seed * 30) % 3, px, 0.62, pz, 1.65, 0.8, 3.9, angle);
      add(3, px - ux * 0.1, 1.16, pz - uz * 0.1, 1.4, 0.52, 2.05, angle);
      for (const end of [-1, 1]) add(4, px + ux * end * 2.5, 0.05, pz + uz * end * 2.5, 2, 0.025, 0.1, angle);
      const rx = Math.abs(ux) * 2 + Math.abs(uz) * 0.9, rz = Math.abs(uz) * 2 + Math.abs(ux) * 0.9;
      colliders.push({ minX: px - rx, maxX: px + rx, minZ: pz - rz, maxZ: pz + rz, maxY: 1.5, parked: true });
    }
    batches.forEach((items, i) => {
      if (!items.length) return;
      const mesh = new THREE.InstancedMesh(box, materials[i], items.length);
      items.forEach((m, j) => mesh.setMatrixAt(j, m)); mesh.castShadow = true; group.add(mesh);
    });
    return { group, colliders };
  };
}
