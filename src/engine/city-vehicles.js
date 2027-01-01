import * as THREE from 'three';
import { buildTrafficCarMesh } from './traffic.js';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';

export function buildCityTrafficVehicle(color, spec) {
  if (spec.type !== 'bike' && spec.type !== 'van') {
    const mesh = buildTrafficCarMesh(color, spec.type === 'taxi' ? { ...spec, type: 'sedan' } : spec);
    if (spec.type === 'taxi') {
      const sign = new THREE.Mesh(new THREE.BoxGeometry(0.65, 0.24, 0.36),
        new THREE.MeshStandardMaterial({ color: 0xffcc52, emissive: 0xffa523, emissiveIntensity: 0.25 }));
      sign.position.y = 1.7; mesh.group.add(sign);
    }
    return mesh;
  }
  const group = new THREE.Group();
  const paint = new THREE.MeshStandardMaterial({ color, metalness: 0.25, roughness: 0.4 });
  const rubber = new THREE.MeshStandardMaterial({ color: 0x202329, roughness: 0.9 });
  const glass = new THREE.MeshStandardMaterial({ color: 0x284552, roughness: 0.18 });
  const headMat = new THREE.MeshStandardMaterial({ color: 0xffe8c4, emissive: 0xffdc9a, emissiveIntensity: 0.5 });
  const brakeMat = new THREE.MeshStandardMaterial({ color: 0xf33c31, emissive: 0xff2015, emissiveIntensity: 0.7 });
  function part(geometry, mat, x, y, z) {
    const mesh = new THREE.Mesh(geometry, mat); mesh.position.set(x, y, z); group.add(mesh); return mesh;
  }
  function box(w, h, d, mat, x, y, z) {
    return part(new RoundedBoxGeometry(w, h, d, 2, Math.min(0.06, w / 4, h / 4, d / 4)), mat, x, y, z);
  }
  const wheels = [];
  function wheel(x, z, r, width) {
    const mesh = part(new THREE.CylinderGeometry(r, r, width, 12).rotateZ(Math.PI / 2), rubber, x, r, z);
    const hub = new THREE.Mesh(new THREE.CylinderGeometry(r * 0.58, r * 0.58, width * 1.03, 12).rotateZ(Math.PI / 2),
      new THREE.MeshStandardMaterial({ color: 0xbac4cc, metalness: 0.8, roughness: 0.25 }));
    mesh.add(hub);
    wheels.push(mesh);
  }
  if (spec.type === 'bike') {
    wheel(0, 0.72, 0.3, 0.15); wheel(0, -0.72, 0.3, 0.17);
    box(0.36, 0.34, 1.25, paint, 0, 0.55, 0);
    box(0.35, 0.12, 0.65, rubber, 0, 0.79, -0.25);
    box(0.7, 0.06, 0.08, rubber, 0, 0.98, 0.54);
    box(0.42, 0.52, 0.28, glass, 0, 1.07, -0.14);
    part(new THREE.SphereGeometry(0.18, 10, 8), paint, 0, 1.48, -0.1);
    box(0.22, 0.16, 0.1, headMat, 0, 0.82, 0.7);
    box(0.18, 0.12, 0.08, brakeMat, 0, 0.7, -0.72);
  } else {
    box(1.9, 1.65, 3.7, paint, 0, 1.3, -0.3);
    box(1.85, 0.85, 1.25, paint, 0, 0.95, 1.65);
    box(1.7, 0.65, 0.06, glass, 0, 1.75, 1.58);
    for (const x of [-0.9, 0.9]) {
      box(0.04, 0.65, 1.15, glass, x, 1.75, 0.95);
      for (const z of [-1.4, 1.3]) wheel(x, z, 0.38, 0.26);
      box(0.35, 0.18, 0.08, headMat, x * 0.7, 0.95, 2.3);
      box(0.2, 0.35, 0.08, brakeMat, x * 0.8, 1.1, -2.2);
      box(0.06, 0.06, 0.25, rubber, x * 1.08, 1.35, 0.55);
      box(0.23, 0.15, 0.24, paint, x * 1.15, 1.55, 1.35);
      box(0.035, 0.025, 2.8, rubber, x * 1.07, 1.12, -0.45);
    }
  }
  wheels.sort((a, b) => b.position.z - a.position.z || a.position.x - b.position.x);
  return { group, headMat, brakeMat, wheels, paintMat: paint };
}
