import * as THREE from 'three';

export function createBuildingDetails() {
  const box = new THREE.BoxGeometry(1, 1, 1), cylinder = new THREE.CylinderGeometry(1, 1, 1, 10);
  const plane = new THREE.PlaneGeometry(1, 1);
  const materials = {
    plaster: new THREE.MeshStandardMaterial({ color: 0xb9a58c }),
    tank: new THREE.MeshStandardMaterial({ color: 0x455965, roughness: 0.7 }),
    awning: new THREE.MeshStandardMaterial({ color: 0x447968, roughness: 0.9 }),
  };
  const labels = ['GENERAL STORE', 'CAFE', 'BAKERY', 'BOOK SHOP'];
  const signs = labels.map(label => {
    const canvas = document.createElement('canvas'); canvas.width = 256; canvas.height = 64;
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#214a52'; ctx.fillRect(0, 0, 256, 64);
    ctx.strokeStyle = '#d4b88c'; ctx.lineWidth = 4; ctx.strokeRect(3, 3, 250, 58);
    ctx.fillStyle = '#fff0ce'; ctx.font = 'bold 25px sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText(label, 128, 32, 238);
    const map = new THREE.CanvasTexture(canvas); map.colorSpace = THREE.SRGBColorSpace;
    return new THREE.MeshStandardMaterial({ map, roughness: 0.8 });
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
      if (seed > 0.42) {
        add('plaster', x - w * 0.22, h + 0.9, z - d * 0.2, w * 0.32, 1.8, d * 0.32);
        add('tank', x + w * 0.22, h + 0.85, z - d * 0.18, 0.75, 1.7, 0.75);
      }
      if (district === 'residential' || seed < 0.23) return;
      const dx = roadX - x, dz = roadZ - z;
      const eastWest = Math.abs(dx) > Math.abs(dz);
      const nx = eastWest ? Math.sign(dx) : 0, nz = eastWest ? 0 : Math.sign(dz);
      const angle = Math.atan2(nx, nz), edge = eastWest ? w / 2 : d / 2;
      const frontX = x + nx * edge, frontZ = z + nz * edge;
      add('awning', frontX + nx * 0.65, 2.65, frontZ + nz * 0.65, 3.4, 0.16, 1.4, angle);
      add('sign' + Math.floor(seed * 4), frontX + nx * 0.04, 3.3, frontZ + nz * 0.04, 3.2, 0.8, 1, angle);
    }
    function finish() {
      for (const [key, matrices] of batches) {
        const geometry = key === 'tank' ? cylinder : key.startsWith('sign') ? plane : box;
        const material = key.startsWith('sign') ? signs[Number(key.slice(4))] : materials[key];
        const mesh = new THREE.InstancedMesh(geometry, material, matrices.length);
        matrices.forEach((m, i) => mesh.setMatrixAt(i, m));
        mesh.receiveShadow = true; group.add(mesh);
      }
      return group;
    }
    return { building, finish };
  }
  return { createTile };
}
