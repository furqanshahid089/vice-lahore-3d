import * as THREE from 'three';

let material;
function beamMaterial() {
  if (material) return material;
  const size = 128, pixels = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    // UV 1 is the near edge of the rotated ground plane.
    const distance = 1 - (y + 0.5) / size;
    const side = (x + 0.5) / size * 2 - 1;
    const spread = 0.10 + distance * 0.70;
    const left = Math.exp(-Math.pow((side + 0.18) / spread, 2) * 2);
    const right = Math.exp(-Math.pow((side - 0.18) / spread, 2) * 2);
    const alpha = Math.min(1, (left + right) * 0.65) * Math.pow(1 - distance, 2) *
      Math.min(1, (1 - distance) * 18);
    pixels.set([255, 229, 185, Math.round(alpha * 255)], (y * size + x) * 4);
  }
  const map = new THREE.DataTexture(pixels, size, size, THREE.RGBAFormat);
  map.colorSpace = THREE.SRGBColorSpace;
  map.magFilter = map.minFilter = THREE.LinearFilter; map.needsUpdate = true;
  material = new THREE.MeshBasicMaterial({ map, transparent: true, opacity: 0.42,
    blending: THREE.AdditiveBlending, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2 });
  return material;
}

export function createHeadlightProjection(parent, halfLength) {
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(5.4, 18).rotateX(-Math.PI / 2), beamMaterial());
  mesh.position.set(0, 0.045, halfLength + 9);
  mesh.visible = false;
  parent.add(mesh);
  return mesh;
}
