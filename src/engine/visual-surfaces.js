import * as THREE from 'three';

const hash = (x, y, seed) => {
  let n = Math.imul(x + seed, 374761393) + Math.imul(y, 668265263);
  n = Math.imul(n ^ (n >>> 13), 1274126177);
  return ((n ^ (n >>> 16)) >>> 0) / 4294967296;
};
const smooth = t => t * t * (3 - 2 * t);
function noise(x, y, period, seed) {
  const ix = Math.floor(x), iy = Math.floor(y), fx = smooth(x - ix), fy = smooth(y - iy);
  const h = (a, b) => hash((a % period + period) % period, (b % period + period) % period, seed);
  const a = h(ix, iy) * (1 - fx) + h(ix + 1, iy) * fx;
  const b = h(ix, iy + 1) * (1 - fx) + h(ix + 1, iy + 1) * fx;
  return a * (1 - fy) + b * fy;
}

let surfaces;
export function createRoadSurfaceMaps() {
  if (surfaces) return surfaces;
  const size = 512, count = size * size;
  const color = new Uint8Array(count * 4), rough = new Uint8Array(count * 4);
  const normal = new Uint8Array(count * 4), height = new Float32Array(count);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const u = x / size, v = y / size, i = y * size + x, k = i * 4;
    const broad = noise(u * 5, v * 5, 5, 12);
    const mid = noise(u * 23, v * 23, 23, 42);
    const fine = noise(u * 96, v * 96, 96, 72);
    const grain = hash(x, y, 51);
    // Thin cracks appear in patches. Periodic noise keeps the edges seamless.
    const crack = Math.max(0, 1 - Math.abs(mid - 0.5) * 55) * Math.min(1, Math.max(0, (broad - 0.54) * 8));
    const c = Math.max(85, Math.min(250, 171 + broad * 26 + fine * 23 + grain * 22 - crack * 76));
    color.set([c, c, c, 255], k);
    const r = Math.round(255 * Math.min(1, Math.max(0.08, 0.22 + broad * 0.65 + fine * 0.12 - crack * 0.08)));
    rough.set([r, r, r, 255], k);
    height[i] = fine * 0.48 + grain * 0.22 - crack * 0.65;
  }
  const at = (x, y) => height[((y + size) % size) * size + (x + size) % size];
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const nx = (at(x - 1, y) - at(x + 1, y)) * 0.75;
    const ny = (at(x, y - 1) - at(x, y + 1)) * 0.75;
    const len = Math.hypot(nx, ny, 1), k = (y * size + x) * 4;
    normal.set([Math.round((nx / len * 0.5 + 0.5) * 255), Math.round((ny / len * 0.5 + 0.5) * 255),
      Math.round((1 / len * 0.5 + 0.5) * 255), 255], k);
  }
  function texture(bytes, srgb = false) {
    const t = new THREE.DataTexture(bytes, size, size, THREE.RGBAFormat);
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipMapLinearFilter;
    t.generateMipmaps = true; t.anisotropy = 8;
    if (srgb) t.colorSpace = THREE.SRGBColorSpace;
    t.needsUpdate = true; return t;
  }
  surfaces = { map: texture(color, true), normalMap: texture(normal), roughnessMap: texture(rough) };
  return surfaces;
}

export function createCityRoadMaterial() {
  const maps = createRoadSurfaceMaps(), wet = { value: 0.62 };
  const material = new THREE.MeshStandardMaterial({
    ...maps, color: 0x626b72, roughness: 1, metalness: 0.08, normalScale: new THREE.Vector2(0.65, 0.65),
    side: THREE.DoubleSide,
  });
  material.onBeforeCompile = shader => {
    shader.uniforms.uRoadWetness = wet;
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform float uRoadWetness;')
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
        float puddle = (1.0 - smoothstep(0.24, 0.48, roughnessFactor)) * smoothstep(0.35, 0.9, uRoadWetness);
        roughnessFactor = mix(0.94, mix(roughnessFactor * 0.65, 0.045, puddle), uRoadWetness);
        diffuseColor.rgb *= 1.0 - uRoadWetness * (0.12 + puddle * 0.13);`);
  };
  material.customProgramCacheKey = () => 'city-road-wet-v1';
  return { material, update(wetness) {
    wet.value = wetness;
    material.normalScale.setScalar(0.65 - wetness * 0.43);
    material.metalness = 0.08 + wetness * 0.16;
  } };
}

let paving;
export function createPavingMaterial() {
  if (paving) return paving;
  const size = 256, bytes = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const row = Math.floor(y / 32), sx = (x + (row % 2) * 16) % size;
    const edge = Math.min(sx % 32, 31 - sx % 32, y % 32, 31 - y % 32);
    const slab = hash(Math.floor(sx / 32), row, 113);
    const c = edge < 1 ? 104 : Math.round(183 + slab * 24 + hash(x, y, 9) * 14);
    bytes.set([c, c, c, 255], (y * size + x) * 4);
  }
  const map = new THREE.DataTexture(bytes, size, size, THREE.RGBAFormat);
  map.wrapS = map.wrapT = THREE.RepeatWrapping; map.colorSpace = THREE.SRGBColorSpace;
  map.magFilter = THREE.LinearFilter; map.minFilter = THREE.LinearMipmapLinearFilter;
  map.generateMipmaps = true; map.anisotropy = 8; map.needsUpdate = true;
  paving = new THREE.MeshStandardMaterial({ map, color: 0xc6b9a5, roughness: 0.88, side: THREE.DoubleSide });
  return paving;
}

let contact;
export function createContactMaterial() {
  if (contact) return contact;
  const size = 64, bytes = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const d = Math.hypot((x + 0.5) / size * 2 - 1, (y + 0.5) / size * 2 - 1);
    const alpha = Math.round(255 * (1 - smooth(Math.min(1, d))));
    bytes.set([22, 19, 16, alpha], (y * size + x) * 4);
  }
  const map = new THREE.DataTexture(bytes, size, size, THREE.RGBAFormat);
  map.colorSpace = THREE.SRGBColorSpace; map.magFilter = THREE.LinearFilter; map.minFilter = THREE.LinearFilter; map.needsUpdate = true;
  contact = new THREE.MeshBasicMaterial({ map, transparent: true, opacity: 0.42, depthWrite: false,
    polygonOffset: true, polygonOffsetFactor: -1 });
  return contact;
}

let alloy;
export function createAlloyMap() {
  if (alloy) return alloy;
  const size = 128, bytes = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const dx = (x + 0.5) / size * 2 - 1, dy = (y + 0.5) / size * 2 - 1;
    const r = Math.hypot(dx, dy), a = Math.atan2(dy, dx);
    const spoke = Math.cos(a * 5 + r * 0.8) > 0.48;
    const value = r < 0.2 ? 185 : r > 0.88 ? 215 : spoke ? 175 + 30 * Math.cos(a) : 48 + r * 18;
    bytes.set([value, value, value, 255], (y * size + x) * 4);
  }
  alloy = new THREE.DataTexture(bytes, size, size, THREE.RGBAFormat);
  alloy.colorSpace = THREE.SRGBColorSpace; alloy.magFilter = THREE.LinearFilter;
  alloy.minFilter = THREE.LinearMipmapLinearFilter; alloy.generateMipmaps = true; alloy.needsUpdate = true;
  return alloy;
}

// Direction-based clouds avoid seams when the sky dome follows the player.
export const SKY_CLOUD_GLSL = `
  float cloudHash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
  float cloudNoise(vec2 p) {
    vec2 i = floor(p), f = fract(p); f = f*f*(3.0-2.0*f);
    return mix(mix(cloudHash(i), cloudHash(i+vec2(1,0)), f.x),
      mix(cloudHash(i+vec2(0,1)), cloudHash(i+vec2(1,1)), f.x), f.y);
  }
  float skyClouds(vec3 d, float t) {
    vec2 p = d.xz / max(0.16, d.y + 0.19) * 2.8 + vec2(t * 0.008, t * 0.003);
    float n = cloudNoise(p) * 0.55 + cloudNoise(p * 2.03 + 13.1) * 0.27
      + cloudNoise(p * 4.07 + 7.2) * 0.13 + cloudNoise(p * 8.1) * 0.05;
    return smoothstep(0.47, 0.73, n) * smoothstep(0.025, 0.16, d.y);
  }
`;

export function bakeCityEnvironment(scene, renderer) {
  if (!renderer) return null;
  const env = new THREE.Scene();
  const mat = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    uniforms: {},
    vertexShader: 'varying vec3 d; void main(){d=position; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0);}',
    fragmentShader: `varying vec3 d; void main(){
      vec3 v=normalize(d); float h=clamp(v.y,0.0,1.0);
      vec3 c=mix(vec3(0.84,0.59,0.39),vec3(0.19,0.40,0.64),smoothstep(0.0,0.8,h));
      c=mix(vec3(0.20,0.18,0.15),c,smoothstep(-0.18,0.03,v.y));
      c+=vec3(1.0,0.75,0.45)*pow(max(dot(v,normalize(vec3(-0.7,0.3,-0.5))),0.0),48.0)*1.6;
      gl_FragColor=vec4(c,1.0);
    }`,
  });
  const geometry = new THREE.SphereGeometry(40, 24, 16);
  env.add(new THREE.Mesh(geometry, mat));
  const generator = new THREE.PMREMGenerator(renderer);
  const target = generator.fromScene(env, 0.02);
  scene.environment = target.texture; scene.environmentIntensity = 0.72;
  generator.dispose(); geometry.dispose(); mat.dispose();
  return target;
}
