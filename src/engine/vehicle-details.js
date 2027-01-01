import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';

// Close-range trim for the player vehicle. Traffic keeps its lighter meshes.
export function addVehicleDetails(parent, spec, paint) {
  const trim = new THREE.MeshStandardMaterial({ color: 0x20252b, roughness: 0.62 });
  const metal = new THREE.MeshStandardMaterial({ color: 0xaebbc5, metalness: 0.8, roughness: 0.25 });
  const glass = new THREE.MeshPhysicalMaterial({ color: 0x526778, metalness: 0.75, roughness: 0.12 });
  function box(w, h, d, material, x, y, z, radius = 0.025) {
    const mesh = new THREE.Mesh(new RoundedBoxGeometry(w, h, d, 2, Math.min(radius, w / 3, h / 3, d / 3)), material);
    mesh.position.set(x, y, z);
    parent.add(mesh);
    return mesh;
  }
  const halfW = spec.w / 2, halfL = spec.len / 2;
  const belt = 0.36 + spec.h;
  for (const side of [-1, 1]) {
    const x = side * (halfW + 0.015);
    box(0.055, 0.08, spec.len * 0.42, trim, x, 0.43, 0);
    if (spec.type !== 'van') {
      box(0.035, 0.32, 0.025, trim, x, belt - 0.19, -0.3);
      box(0.065, 0.065, 0.24, metal, x, belt - 0.08, -0.12);
      box(0.07, 0.065, 0.25, trim, x, belt + 0.03, spec.cabL * 0.28);
      box(0.25, 0.16, 0.29, paint, side * (halfW + 0.12), belt + 0.10, spec.cabL * 0.29, 0.07);
      box(0.19, 0.11, 0.025, glass, side * (halfW + 0.12), belt + 0.10, spec.cabL * 0.29 - 0.14);
    }
    box(0.32, 0.10, 0.08, trim, side * halfW * 0.68, 0.44, -halfL - 0.04);
  }
}
