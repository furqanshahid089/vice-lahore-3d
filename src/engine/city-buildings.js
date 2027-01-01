import * as THREE from 'three';
import { createContactMaterial } from './visual-surfaces.js';

export function createBuildingDetails() {
  const box = new THREE.BoxGeometry(1, 1, 1), cylinder = new THREE.CylinderGeometry(1, 1, 1, 10);
  const crown = new THREE.IcosahedronGeometry(1, 1);
  const plane = new THREE.PlaneGeometry(1, 1);
  const archShape = new THREE.Shape();
  archShape.moveTo(-0.5, 0); archShape.lineTo(-0.5, 0.55);
  archShape.quadraticCurveTo(-0.5, 1, 0, 1);
  archShape.quadraticCurveTo(0.5, 1, 0.5, 0.55); archShape.lineTo(0.5, 0); archShape.closePath();
  const arch = new THREE.ShapeGeometry(archShape);
  const contactPlane = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
  const materials = {
    contact: createContactMaterial(),
    plaster: new THREE.MeshStandardMaterial({ color: 0xb9a58c }),
    tank: new THREE.MeshStandardMaterial({ color: 0x455965, roughness: 0.7 }),
    awning: new THREE.MeshStandardMaterial({ color: 0x447968, roughness: 0.9 }),
    grass: new THREE.MeshStandardMaterial({ color: 0x587d46 }),
    leaf: new THREE.MeshStandardMaterial({ color: 0x48733b, flatShading: true }),
    wood: new THREE.MeshStandardMaterial({ color: 0x956e46 }),
    sandstone: new THREE.MeshStandardMaterial({ color: 0xc28e69, roughness: 0.95 }),
    rail: new THREE.MeshStandardMaterial({ color: 0x48545a, metalness: 0.6, roughness: 0.45 }),
    glass: new THREE.MeshStandardMaterial({ color: 0x35505c, roughness: 0.25 }),
  };
  const labels = [['GENERAL STORE', 'جنرل اسٹور'], ['CAFE', 'کیفے'], ['BAKERY', 'بیکری'], ['BOOK SHOP', 'کتاب گھر']];
  const signs = labels.map(label => {
    const canvas = document.createElement('canvas'); canvas.width = 256; canvas.height = 64;
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#214a52'; ctx.fillRect(0, 0, 256, 64);
    ctx.strokeStyle = '#d4b88c'; ctx.lineWidth = 4; ctx.strokeRect(3, 3, 250, 58);
    ctx.fillStyle = '#fff0ce'; ctx.font = 'bold 20px sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText(label[0], 128, 19, 238); ctx.font = 'bold 22px sans-serif'; ctx.fillText(label[1], 128, 46, 238);
    const map = new THREE.CanvasTexture(canvas); map.colorSpace = THREE.SRGBColorSpace;
    return new THREE.MeshStandardMaterial({ map, emissiveMap: map, emissive: 0xffffff, emissiveIntensity: 0, roughness: 0.8 });
  });
  function createTile() {
    const batches = new Map(), group = new THREE.Group();
    const matrix = new THREE.Matrix4(), q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0);
    function add(key, x, y, z, w, h, d, angle = 0) {
      q.setFromAxisAngle(up, angle);
      matrix.compose(new THREE.Vector3(x, y, z), q, new THREE.Vector3(w, h, d));
      if (!batches.has(key)) batches.set(key, []);
      batches.get(key).push(matrix.clone());
    }
    function building(x, z, w, d, h, roadX, roadZ, district, seed) {
      add('contact', x, -0.09, z, w * 1.55, 1, d * 1.55);
      // Roof parapets and floor slabs give the skyline a finished edge.
      if (seed > 0.16) {
        for (const side of [-1, 1]) {
          add('plaster', x + side * (w / 2 - 0.09), h + 0.22, z, 0.18, 0.44, d);
          add('plaster', x, h + 0.22, z + side * (d / 2 - 0.09), w, 0.44, 0.18);
        }
      }
      if (seed > 0.42) {
        add('plaster', x - w * 0.22, h + 0.9, z - d * 0.2, w * 0.32, 1.8, d * 0.32);
        add('tank', x + w * 0.22, h + 0.85, z - d * 0.18, 0.75, 1.7, 0.75);
      }
      const dx = roadX - x, dz = roadZ - z;
      const eastWest = Math.abs(dx) > Math.abs(dz);
      const nx = eastWest ? Math.sign(dx) : 0, nz = eastWest ? 0 : Math.sign(dz);
      const angle = Math.atan2(nx, nz), edge = eastWest ? w / 2 : d / 2;
      const frontX = x + nx * edge, frontZ = z + nz * edge;
      add('glass', frontX + nx * 0.04, 1.15, frontZ + nz * 0.04, 1.25, 2.2, 0.12, angle);
      const facadeWidth = eastWest ? d : w;
      if (seed > 0.22) {
        const trim = district === 'heritage' ? 'wood' : 'plaster';
        for (let y = 3; y < Math.min(h - 0.5, 18); y += 3.2) {
          add(trim, frontX + nx * 0.09, y, frontZ + nz * 0.09, facadeWidth, 0.14, 0.25, angle);
        }
        for (const side of [-1, 1]) {
          const along = side * (facadeWidth / 2 - 0.16);
          add(trim, frontX + Math.cos(angle) * along + nx * 0.06, h / 2,
            frontZ - Math.sin(angle) * along + nz * 0.06, 0.23, h, 0.22, angle);
        }
      }
      if (district === 'commercial' && seed > 0.55) {
        for (const side of [-1, 1]) {
          const along = side * facadeWidth * 0.23;
          add('glass', frontX + Math.cos(angle) * along + nx * 0.05, 1.4,
            frontZ - Math.sin(angle) * along + nz * 0.05, facadeWidth * 0.34, 1.65, 0.13, angle);
        }
      }
      if (district === 'residential' && seed > 0.35) {
        for (let y = 3.2; y < Math.min(h - 1, 13); y += 3.2) {
          add('plaster', frontX + nx * 0.5, y, frontZ + nz * 0.5, 3, 0.18, 1.1, angle);
          add('wood', frontX + nx * 1.0, y + 0.65, frontZ + nz * 1.0, 3, 0.1, 0.1, angle);
          for (const along of [-1.35, 0, 1.35]) {
            add('rail', frontX + nx + Math.cos(angle) * along, y + 0.35,
              frontZ + nz - Math.sin(angle) * along, 0.045, 0.65, 0.045, angle);
          }
        }
      }
      if (district === 'heritage') {
        const count = Math.max(1, Math.min(5, Math.floor(facadeWidth / 3)));
        for (let y = 3.4; y < Math.min(h - 1.5, 13); y += 3.2) {
          for (let i = 0; i < count; i++) {
            const along = ((i + 0.5) / count - 0.5) * facadeWidth;
            add('archStone', frontX + Math.cos(angle) * along + nx * 0.12, y,
              frontZ - Math.sin(angle) * along + nz * 0.12, 1.55, 2.0, 1, angle);
            add('arch', frontX + Math.cos(angle) * along + nx * 0.15, y + 0.12,
              frontZ - Math.sin(angle) * along + nz * 0.15, 1.2, 1.7, 1, angle);
          }
        }
      }
      if (district === 'commercial' && seed > 0.65) {
        for (let along = -facadeWidth / 2 + 1; along < facadeWidth / 2; along += 2.5) {
          add('plaster', frontX + Math.cos(angle) * along + nx * 0.18, h / 2,
            frontZ - Math.sin(angle) * along + nz * 0.18, 0.12, h, 0.38, angle);
        }
        add('glass', frontX + nx * 0.7, 2.8, frontZ + nz * 0.7, facadeWidth * 0.72, 0.16, 1.5, angle);
      }
      if (district === 'residential' || seed < 0.23) return;
      add('awning', frontX + nx * 0.65, 2.65, frontZ + nz * 0.65, 3.4, 0.16, 1.4, angle);
      add('sign' + Math.floor(seed * 4), frontX + nx * 0.04, 3.3, frontZ + nz * 0.04, 3.2, 0.8, 1, angle);
      if (seed > 0.7) {
        add('wood', frontX + nx * 1.1, 0.55, frontZ + nz * 1.1, 1.6, 1.1, 0.8, angle);
        add('awning', frontX + nx * 1.1, 1.15, frontZ + nz * 1.1, 1.7, 0.12, 0.9, angle);
      }
    }
    function park(x, z, w, d) {
      add('grass', x, 0.02, z, w, 0.08, d);
      add('plaster', x, 0.08, z, 1.5, 0.06, d);
      for (const dx of [-0.3, 0.3]) {
        add('wood', x + dx * w, 1.5, z - d * 0.22, 0.16, 3, 0.16);
        add('crown', x + dx * w, 3.2, z - d * 0.22, 1.7, 1.9, 1.7);
      }
      add('wood', x + w * 0.25, 0.55, z + d * 0.25, 1.8, 0.16, 0.55);
    }
    function polygon(points, height, historic) {
      let area = 0;
      for (let i = 0; i < points.length; i++) {
        const a = points[i], b = points[(i + 1) % points.length];
        area += a[0] * b[1] - b[0] * a[1];
      }
      for (let i = 0; i < points.length; i++) {
        const a = points[i], b = points[(i + 1) % points.length];
        const dx = b[0] - a[0], dz = b[1] - a[1], length = Math.hypot(dx, dz);
        if (length < 4) continue;
        const nx = Math.sign(area) * dz / length, nz = -Math.sign(area) * dx / length;
        const angle = Math.atan2(nx, nz), x = (a[0] + b[0]) / 2, z = (a[1] + b[1]) / 2;
        add('plaster', x + nx * 0.06, height - 0.18, z + nz * 0.06, length + 0.12, 0.25, 0.25, angle);
        for (let y = 3.1; y < Math.min(height - 0.5, 22); y += historic ? 3 : 3.4) {
          add(historic ? 'wood' : 'plaster', x + nx * 0.06, y, z + nz * 0.06, length, 0.12, 0.18, angle);
          if (historic && length > 6) {
            const count = Math.min(8, Math.floor(length / 3));
            for (let j = 0; j < count; j++) {
              const along = ((j + 0.5) / count - 0.5) * length;
              add('arch', x + dx / length * along + nx * 0.085, y + 0.2,
                z + dz / length * along + nz * 0.085, 1.05, 1.55, 1, angle);
            }
          }
        }
      }
    }
    function finish() {
      for (const [key, matrices] of batches) {
        const geometry = key === 'contact' ? contactPlane : key === 'tank' ? cylinder : key === 'crown' ? crown : key.startsWith('arch') ? arch : key.startsWith('sign') ? plane : box;
        const material = key === 'arch' ? materials.glass : key === 'archStone' ? materials.sandstone : key.startsWith('sign') ? signs[Number(key.slice(4))] : materials[key];
        const mesh = new THREE.InstancedMesh(geometry, material, matrices.length);
        matrices.forEach((m, i) => mesh.setMatrixAt(i, m));
        mesh.receiveShadow = true; group.add(mesh);
      }
      return group;
    }
    return { building, park, polygon, finish };
  }
  return { createTile, updateNight(night) { for (const sign of signs) sign.emissiveIntensity = night * 0.7; } };
}
