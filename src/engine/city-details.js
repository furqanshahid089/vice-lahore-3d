import * as THREE from 'three';

// Reuse a handful of instanced meshes for sidewalk furniture.
export function addCityDetails(scene, world) {
  const batches = new Map();
  const materials = {
    wood: new THREE.MeshStandardMaterial({ color: 0x9c6039, roughness: 0.8 }),
    steel: new THREE.MeshStandardMaterial({ color: 0x344954, metalness: 0.55, roughness: 0.5 }),
    stone: new THREE.MeshStandardMaterial({ color: 0xd4b695, roughness: 0.9 }),
    leaf: new THREE.MeshStandardMaterial({ color: 0x408052, roughness: 0.85 }),
    paint: new THREE.MeshStandardMaterial({ color: 0xe4dbbd, roughness: 0.9 }),
  };
  const box = new THREE.BoxGeometry(1, 1, 1);
  const shrub = new THREE.IcosahedronGeometry(1, 1);
  function add(kind, shape, x, y, z, sx, sy, sz) {
    const key = kind + shape;
    if (!batches.has(key)) batches.set(key, { kind, shape, matrices: [] });
    const matrix = new THREE.Matrix4().compose(
      new THREE.Vector3(x, y, z), new THREE.Quaternion(), new THREE.Vector3(sx, sy, sz)
    );
    batches.get(key).matrices.push(matrix);
  }
  function clear(x, z, r) {
    return !world.colliders.some(b => x + r > b.minX && x - r < b.maxX && z + r > b.minZ && z - r < b.maxZ);
  }
  for (const x of [-24, 24, 97]) {
    for (const z of [-126, -60, 22, 68, 126]) {
      if (!clear(x, z, 1.6)) continue;
      const y = world.getSurfaceAt(x, z).y;
      // Bench slats and supports
      for (const dz of [-0.24, 0, 0.24]) add('wood', 'box', x, y + 0.52, z + dz, 1.8, 0.09, 0.19);
      for (const dx of [-0.65, 0.65]) add('steel', 'box', x + dx, y + 0.25, z, 0.12, 0.5, 0.5);
      add('wood', 'box', x, y + 0.88, z - 0.28, 1.8, 0.27, 0.1);
      for (const dx of [-1.5, 1.5]) {
        add('stone', 'box', x + dx, y + 0.23, z, 0.55, 0.46, 0.55);
        add('leaf', 'shrub', x + dx, y + 0.65, z, 0.4, 0.43, 0.4);
      }
    }
  }
  // Canal-side railings, kept clear of the roadway.
  for (let z = -136; z < 136; z += 4) {
    const x = -68;
    if (!clear(x, z, 1)) continue;
    const y = world.getSurfaceAt(x, z).y;
    add('steel', 'box', x, y + 0.55, z, 0.12, 1.1, 0.12);
    add('steel', 'box', x, y + 1.06, z + 2, 0.1, 0.1, 4);
    add('steel', 'box', x, y + 0.55, z + 2, 0.07, 0.07, 4);
  }
  // Mark parking bays around the existing garage, leaving its entrance clear.
  for (const x of [26, 30, 42, 46]) {
    for (const z of [27, 51]) {
      add('paint', 'box', x, 0.035, z, 0.09, 0.025, 4.8);
      add('paint', 'box', x - 1.7, 0.035, z - 2.4, 3.4, 0.025, 0.09);
    }
  }
  for (const { kind, shape, matrices } of batches.values()) {
    const mesh = new THREE.InstancedMesh(shape === 'box' ? box : shrub, materials[kind], matrices.length);
    matrices.forEach((matrix, i) => mesh.setMatrixAt(i, matrix));
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    scene.add(mesh);
  }
  const signs = [
    [-22, -58, 'LIBERTY CHOWK'], [22, 60, 'MAIN BLVD GULBERG'],
    [96, -62, 'M.M. ALAM ROAD'], [-65, 10, 'LAHORE CANAL'],
  ];
  for (const [x, z, label] of signs) {
    if (!clear(x, z, 0.6)) continue;
    const y = world.getSurfaceAt(x, z).y;
    const canvas = document.createElement('canvas');
    canvas.width = 512; canvas.height = 96;
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#164b42'; ctx.fillRect(0, 0, 512, 96);
    ctx.strokeStyle = '#e3eadb'; ctx.lineWidth = 5; ctx.strokeRect(5, 5, 502, 86);
    ctx.fillStyle = '#fff'; ctx.font = 'bold 34px sans-serif';
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText(label, 256, 48, 480);
    const texture = new THREE.CanvasTexture(canvas);
    texture.colorSpace = THREE.SRGBColorSpace;
    const post = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.09, 2.6, 8), materials.steel);
    post.position.set(x, y + 1.3, z); scene.add(post);
    const sign = new THREE.Mesh(new THREE.PlaneGeometry(3.1, 0.58),
      new THREE.MeshStandardMaterial({ map: texture, side: THREE.DoubleSide, roughness: 0.7 }));
    sign.position.set(x, y + 2.5, z); scene.add(sign);
  }
}
