import * as THREE from 'three';

const smooth = (a, b, x) => {
  const t = Math.max(0, Math.min(1, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

// Coordinates are in the vehicle's local space, with +Z pointing forward.
export function deformVehiclePoint(point, damage, width, length, out = new THREE.Vector3()) {
  const x = point.x, y = point.y, z = point.z;
  const front = damage.front * smooth(0.18, 0.96, z / (length / 2));
  const rear = damage.rear * smooth(0.18, 0.96, -z / (length / 2));
  const left = damage.left * smooth(0.35, 1, -x / (width / 2));
  const right = damage.right * smooth(0.35, 1, x / (width / 2));
  const buckle = (front + rear + left + right) * 0.07 * Math.sin(z * 8 + x * 6);
  return out.set(x + (left - right) * 0.30, y + buckle,
    z - front * 0.58 + rear * 0.48);
}

export function createVehicleDeformation(parent, paint, width, length, height = 1) {
  parent.updateWorldMatrix(true, true);
  const inverseParent = parent.matrixWorld.clone().invert(), parts = [];
  parent.traverse(mesh => {
    if (!mesh.isMesh || mesh.material !== paint || !mesh.geometry?.attributes.position) return;
    const toParent = inverseParent.clone().multiply(mesh.matrixWorld), fromParent = toParent.clone().invert();
    parts.push({ mesh, toParent, fromParent, original: mesh.geometry, geometry: null });
  });
  const marks = {};
  const material = new THREE.MeshStandardMaterial({ color: 0x55504a, roughness: 0.85,
    metalness: 0.25, side: THREE.DoubleSide, transparent: true, depthWrite: false,
    polygonOffset: true, polygonOffsetFactor: -2 });
  for (const zone of ['front', 'rear', 'left', 'right']) {
    const vertices = [];
    for (let i = 0; i < 9; i++) {
      const u = ((i * 37) % 17) / 17, v = ((i * 13 + 3) % 19) / 19;
      const y = 0.42 + v * Math.min(0.4, height * 0.45);
      if (zone === 'front' || zone === 'rear') {
        const x = (u - 0.5) * width * 0.82, z = (zone === 'front' ? 1 : -1) * (length / 2 + 0.015);
        vertices.push(x, y, z, x + 0.17, y + 0.045, z, x + 0.035, y + 0.025, z);
      } else {
        const x = (zone === 'right' ? 1 : -1) * (width / 2 + 0.025);
        const z = (u - 0.5) * length * 0.72;
        vertices.push(x, y, z, x, y + 0.055, z + 0.26, x, y + 0.018, z + 0.04);
      }
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(vertices, 3));
    geometry.computeVertexNormals();
    const mesh = new THREE.Mesh(geometry, material.clone());
    mesh.visible = false; parent.add(mesh);
    marks[zone] = { mesh, base: new Float32Array(vertices) };
  }
  const p = new THREE.Vector3(), d = new THREE.Vector3();
  let last = '';
  function update(damage) {
    const key = ['front', 'rear', 'left', 'right'].map(k => damage[k].toFixed(3)).join(',');
    if (key === last) return;
    last = key;
    const intact = Object.values(damage).every(v => v === 0);
    for (const part of parts) {
      if (intact && !part.geometry) continue;
      if (!part.geometry) {
        part.geometry = part.original.clone();
        part.mesh.geometry = part.geometry;
      }
      const position = part.geometry.attributes.position, source = part.original.attributes.position;
      for (let i = 0; i < position.count; i++) {
        p.fromBufferAttribute(source, i).applyMatrix4(part.toParent);
        deformVehiclePoint(p, damage, width, length, d).applyMatrix4(part.fromParent);
        position.setXYZ(i, d.x, d.y, d.z);
      }
      position.needsUpdate = true;
      if (intact && part.original.attributes.normal) {
        part.geometry.setAttribute('normal', part.original.attributes.normal.clone());
      } else part.geometry.computeVertexNormals();
      part.geometry.computeBoundingSphere();
    }
    for (const [zone, mark] of Object.entries(marks)) {
      mark.mesh.visible = damage[zone] > 0.08;
      if (!mark.mesh.visible) continue;
      mark.mesh.material.opacity = Math.min(0.85, damage[zone] * 1.8);
      const pos = mark.mesh.geometry.attributes.position;
      for (let i = 0; i < pos.count; i++) {
        p.fromArray(mark.base, i * 3);
        deformVehiclePoint(p, damage, width, length, d);
        pos.setXYZ(i, d.x, d.y, d.z);
      }
      pos.needsUpdate = true; mark.mesh.geometry.computeVertexNormals(); mark.mesh.geometry.computeBoundingSphere();
    }
  }
  return { update };
}
