import * as THREE from 'three';

export function createGroundGlowMaterial() {
  const canvas = document.createElement('canvas'); canvas.width = canvas.height = 128;
  const ctx = canvas.getContext('2d'), gradient = ctx.createRadialGradient(64, 64, 0, 64, 64, 64);
  gradient.addColorStop(0, 'rgba(255,207,133,0.65)');
  gradient.addColorStop(0.45, 'rgba(255,185,90,0.25)');
  gradient.addColorStop(1, 'rgba(255,170,70,0)');
  ctx.fillStyle = gradient; ctx.fillRect(0, 0, 128, 128);
  const map = new THREE.CanvasTexture(canvas); map.colorSpace = THREE.SRGBColorSpace;
  return new THREE.MeshBasicMaterial({ map, transparent: true, opacity: 0,
    blending: THREE.AdditiveBlending, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2 });
}

// A repeatable, mipmapped surface keeps the asphalt readable at driving distance.
export function createAsphaltTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 256;
  const ctx = canvas.getContext('2d'), image = ctx.createImageData(256, 256);
  let seed = 18371;
  const random = () => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return seed / 4294967296; };
  for (let i = 0; i < image.data.length; i += 4) {
    const n = 185 + Math.floor(random() * 53);
    image.data.set([n, n, n, 255], i);
  }
  ctx.putImageData(image, 0, 0);
  for (let i = 0; i < 28; i++) {
    const x = random() * 256, y = random() * 256, r = 8 + random() * 28;
    const gradient = ctx.createRadialGradient(x, y, 0, x, y, r);
    gradient.addColorStop(0, 'rgba(75,83,90,0.28)');
    gradient.addColorStop(1, 'rgba(75,83,90,0)');
    ctx.fillStyle = gradient; ctx.fillRect(x - r, y - r, r * 2, r * 2);
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 4;
  return texture;
}
