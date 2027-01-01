import * as THREE from 'three';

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
