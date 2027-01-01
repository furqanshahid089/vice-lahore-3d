import * as THREE from 'three';

// A shared, instanced crown with curved stems and individual leaflets.
export function createPalmCrownGeometry() {
  const positions = [], colors = [], indices = [];
  const dark = new THREE.Color(0x426b32), light = new THREE.Color(0x8ba34e);
  function vertex(x, y, z, shade) {
    positions.push(x, y, z);
    const c = dark.clone().lerp(light, shade); colors.push(c.r, c.g, c.b);
    return positions.length / 3 - 1;
  }
  for (let f = 0; f < 15; f++) {
    const upper = f >= 11;
    const angle = upper ? (f - 11) * Math.PI / 2 + 0.3 : f * Math.PI * 2 / 11;
    const dx = Math.cos(angle), dz = Math.sin(angle);
    const length = upper ? 1.7 + (f % 2) * 0.3 : 3.1 + (f % 3) * 0.38;
    const point = t => ({ x: dx * length * t, z: dz * length * t,
      y: upper ? Math.sin(t * Math.PI * 0.65) * 1.6 : Math.sin(t * Math.PI) * 0.65 - t * t * 0.8 });
    for (let j = 0; j < 9; j++) {
      const t = j / 9, next = (j + 1) / 9, a = point(t), b = point(next);
      const i = vertex(a.x - dz * 0.035, a.y, a.z + dx * 0.035, 0.6);
      vertex(a.x + dz * 0.035, a.y, a.z - dx * 0.035, 0.6);
      vertex(b.x - dz * 0.025, b.y, b.z + dx * 0.025, 0.6);
      vertex(b.x + dz * 0.025, b.y, b.z - dx * 0.025, 0.6);
      indices.push(i, i + 1, i + 2, i + 2, i + 1, i + 3);
      if (j < 1) continue;
      for (const side of [-1, 1]) {
        const width = Math.sin(t * Math.PI) * 0.66, shade = 0.28 + ((f + j) % 4) * 0.15;
        const k = vertex(a.x, a.y, a.z, shade);
        vertex(b.x, b.y, b.z, shade);
        vertex(a.x + dx * 0.35 - dz * width * side, a.y - 0.2, a.z + dz * 0.35 + dx * width * side, shade * 0.75);
        indices.push(k, k + 1, k + 2);
      }
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geo.setIndex(indices); geo.computeVertexNormals(); return geo;
}
