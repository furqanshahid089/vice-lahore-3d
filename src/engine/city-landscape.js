import * as THREE from 'three';

const hash = (x, z, salt = 0) => {
  const n = Math.sin(x * 127.1 + z * 311.7 + salt * 74.7) * 43758.5453;
  return n - Math.floor(n);
};

// A repeating ground texture with broad patches of soil and fine grass variation.
export function createLandscapeTexture() {
  const size = 128, pixels = new Uint8Array(size * size * 4);
  function noise(x, z, period) {
    const ix = Math.floor(x), iz = Math.floor(z);
    const smooth = t => t * t * (3 - 2 * t);
    const u = smooth(x - ix), v = smooth(z - iz);
    const sample = (a, b) => hash((a + period) % period, (b + period) % period, 18);
    const a = sample(ix, iz) * (1 - u) + sample(ix + 1, iz) * u;
    const b = sample(ix, iz + 1) * (1 - u) + sample(ix + 1, iz + 1) * u;
    return a * (1 - v) + b * v;
  }
  for (let z = 0; z < size; z++) for (let x = 0; x < size; x++) {
    const u = x / size, v = z / size;
    const broad = noise(u * 4, v * 4, 4) * 0.65 + noise(u * 16, v * 16, 16) * 0.35;
    const soil = Math.max(0, Math.min(1, (broad - 0.38) * 2.4));
    const grain = (hash(x, z, 19) - 0.5) * 15, i = (z * size + x) * 4;
    pixels[i] = 100 + soil * 37 + grain;
    pixels[i + 1] = 119 + soil * 13 + grain;
    pixels[i + 2] = 77 + soil * 27 + grain;
    pixels[i + 3] = 255;
  }
  const texture = new THREE.DataTexture(pixels, size, size, THREE.RGBAFormat);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  texture.magFilter = THREE.LinearFilter; texture.minFilter = THREE.LinearMipMapLinearFilter;
  texture.generateMipmaps = true; texture.needsUpdate = true;
  return texture;
}

export function landscapeClearance(x, z, roads, boxes) {
  let clearance = Infinity;
  for (const s of roads) {
    const dx = s.b.x - s.a.x, dz = s.b.z - s.a.z, len2 = dx * dx + dz * dz;
    if (!len2) continue;
    const t = Math.max(0, Math.min(1, ((x - s.a.x) * dx + (z - s.a.z) * dz) / len2));
    clearance = Math.min(clearance, Math.hypot(x - s.a.x - t * dx, z - s.a.z - t * dz) - s.width / 2 - 2);
  }
  for (const b of boxes) {
    const dx = Math.max(b.minX - x, 0, x - b.maxX);
    const dz = Math.max(b.minZ - z, 0, z - b.maxZ);
    clearance = Math.min(clearance, Math.hypot(dx, dz));
  }
  return clearance;
}

function palmLeaves() {
  const vertices = [];
  for (let i = 0; i < 9; i++) {
    const a = i * Math.PI * 2 / 9, dx = Math.cos(a), dz = Math.sin(a);
    function point(t, side) {
      const w = Math.sin(t * Math.PI) * 0.42 * side;
      return [dx * t * 2.5 - dz * w, Math.sin(t * Math.PI) * 0.65 - t * t * 0.55, dz * t * 2.5 + dx * w];
    }
    for (let j = 0; j < 4; j++) {
      const t = j / 4, u = (j + 1) / 4;
      for (const side of [-1, 1]) {
        vertices.push(...point(t, 0), ...point(t, side), ...point(u, side),
          ...point(t, 0), ...point(u, side), ...point(u, 0));
      }
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(vertices, 3));
  g.computeVertexNormals(); return g;
}

export function createCityLandscape() {
  const patch = new THREE.CircleGeometry(1, 12).rotateX(-Math.PI / 2);
  const geometry = {
    patch, trunk: new THREE.CylinderGeometry(0.72, 1, 1, 6),
    crown: new THREE.IcosahedronGeometry(1, 1), shrub: new THREE.IcosahedronGeometry(1, 0),
    palm: palmLeaves(),
  };
  const materials = {
    patch: new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 1 }),
    trunk: new THREE.MeshStandardMaterial({ color: 0x74553a, roughness: 1 }),
    crown: new THREE.MeshStandardMaterial({ color: 0xffffff, flatShading: true, roughness: 1 }),
    shrub: new THREE.MeshStandardMaterial({ color: 0xffffff, flatShading: true, roughness: 1 }),
    palm: new THREE.MeshStandardMaterial({ color: 0x638c43, side: THREE.DoubleSide, roughness: 1 }),
  };
  const leaves = [0x507c39, 0x658b40, 0x416d38, 0x78964b];
  const grass = [0x607e46, 0x728b50, 0x66834c];
  return function makeTile(tx, tz, size, roads, boxes) {
    const group = new THREE.Group(), batches = new Map(), colliders = [], planted = [];
    const dummy = new THREE.Object3D();
    function add(key, x, y, z, sx, sy, sz, color, angle = 0) {
      dummy.position.set(x, y, z); dummy.rotation.set(0, angle, 0); dummy.scale.set(sx, sy, sz);
      dummy.updateMatrix();
      if (!batches.has(key)) batches.set(key, []);
      batches.get(key).push({ matrix: dummy.matrix.clone(), color });
    }
    function plant(x, z) {
      // Keep the entire planting area inside the tile, away from buildings in adjacent tiles.
      const lx = x - tx * size, lz = z - tz * size;
      if (lx < 12 || lz < 12 || lx > size - 12 || lz > size - 12) return;
      const clear = landscapeClearance(x, z, roads, boxes);
      if (clear < 2 || planted.some(p => Math.hypot(p.x - x, p.z - z) < 5.5)) return;
      const r = hash(x, z, 1), scale = 0.8 + r * 0.45, radius = Math.min(clear - 0.15, 2.3 * scale);
      planted.push({ x, z });
      add('patch', x, -0.105, z, radius, 1, radius * 0.86, grass[Math.floor(hash(x, z, 2) * grass.length)]);
      if (hash(x, z, 3) < 0.24) {
        const h = 4.6 * scale;
        add('trunk', x, h / 2 - 0.1, z, 0.22 * scale, h, 0.22 * scale);
        add('palm', x, h - 0.1, z, scale, scale, scale, undefined, r * 6.28);
      } else {
        const h = 2.8 * scale, color = leaves[Math.floor(hash(x, z, 4) * leaves.length)];
        add('trunk', x, h / 2 - 0.1, z, 0.24 * scale, h, 0.24 * scale);
        add('crown', x, h + 0.65 * scale, z, 1.8 * scale, 1.2 * scale, 1.65 * scale, color, r * 6.28);
        add('crown', x + 1.05 * scale, h + 0.15 * scale, z + 0.45 * scale, 1.25 * scale, 0.9 * scale, 1.15 * scale, color);
        add('crown', x - 0.95 * scale, h + 0.2 * scale, z - 0.5 * scale, 1.2 * scale, 1.0 * scale, 1.2 * scale, color);
      }
      if (clear > 2.8) {
        for (const side of [-1, 1]) add('shrub', x + side * 1.45, 0.22, z + 0.5, 0.65, 0.45, 0.65, 0x698a42);
      }
      colliders.push({ minX: x - 0.24, maxX: x + 0.24, minZ: z - 0.24, maxZ: z + 0.24, maxY: 2.5 * scale });
    }
    // Jittered plots distribute trees through residential and open areas.
    for (let i = 0; i < 16; i++) for (let j = 0; j < 16; j++) {
      const x = tx * size + (i + 0.2 + hash(tx * 16 + i, tz * 16 + j, 5) * 0.6) * size / 16;
      const z = tz * size + (j + 0.2 + hash(tx * 16 + i, tz * 16 + j, 6) * 0.6) * size / 16;
      if (hash(x, z, 7) < 0.58) plant(x, z);
    }
    // Plant along roads where there is room beyond the pavement.
    for (const s of roads) {
      if (s.bridge) continue;
      if (Math.floor((s.a.x + s.b.x) / 2 / size) !== tx ||
          Math.floor((s.a.z + s.b.z) / 2 / size) !== tz) continue;
      const dx = s.b.x - s.a.x, dz = s.b.z - s.a.z, len = Math.hypot(dx, dz);
      if (len < 5) continue;
      for (let d = 4; d < len; d += 12) for (const side of [-1, 1]) {
        const offset = side * (s.width / 2 + 4.4);
        plant(s.a.x + dx * d / len + dz / len * offset, s.a.z + dz * d / len - dx / len * offset);
      }
    }
    for (const [key, entries] of batches) {
      const mesh = new THREE.InstancedMesh(geometry[key], materials[key], entries.length);
      entries.forEach((entry, i) => {
        mesh.setMatrixAt(i, entry.matrix);
        if (entry.color !== undefined) mesh.setColorAt(i, new THREE.Color(entry.color));
      });
      mesh.receiveShadow = true; group.add(mesh);
    }
    return { group, colliders };
  };
}
