import * as THREE from 'three';
import { createDayNightCycle } from './daynight.js';
import { createLahoreMap } from './lahore-map.js';
import { locateLandmarks, buildLandmark } from './lahore-landmarks.js';
import { createCityDetails, findRoundaboutIslands } from './lahore-street-details.js';
import { createCityRoadMaterial, createPavingMaterial, SKY_CLOUD_GLSL, bakeCityEnvironment } from './visual-surfaces.js';
import { createBuildingDetails } from './city-buildings.js';
import { createCityFacades } from './city-facades.js';
import { createCityParking } from './city-parking.js';
import { createCityLandscape, createLandscapeTexture } from './city-landscape.js';

const TILE = 256;
const tileKey = (x, z) => `${x},${z}`;
const random = (x, z, salt = 0) => {
  const n = Math.sin(x * 127.1 + z * 311.7 + salt * 74.7) * 43758.5453;
  return n - Math.floor(n);
};
function segmentDistance(x, z, s) {
  const dx = s.b.x - s.a.x, dz = s.b.z - s.a.z;
  const t = Math.max(0, Math.min(1, ((x - s.a.x) * dx + (z - s.a.z) * dz) / (dx * dx + dz * dz)));
  return Math.hypot(x - s.a.x - t * dx, z - s.a.z - t * dz);
}

export async function loadLahoreData() {
  const response = await fetch(`${import.meta.env.BASE_URL}maps/lahore.json`);
  if (!response.ok) throw Error(`Lahore map could not be loaded (${response.status})`);
  return response.json();
}

export function createLahoreWorld(scene, data, renderer) {
  const map = createLahoreMap(data);
  map.roundabouts = findRoundaboutIslands(map);
  map.roundaboutNodes = new Set(map.segments.filter(s => s.roundabout).flatMap(s => [s.ai, s.bi]));
  const details = createCityDetails();
  const buildingDetails = createBuildingDetails();
  const facades = createCityFacades();
  const parking = createCityParking();
  const landscape = createCityLandscape();
  const signalNodes = new Set();
  for (const s of map.segments) {
    if (s.width < 9 || s.bridge) continue;
    for (const id of [s.ai, s.bi]) {
      const a = map.nodes[s.ai], b = map.nodes[s.bi];
      if (!map.roundaboutNodes.has(id) && map.adjacency[id].length >= 3 && Math.hypot(a.x - b.x, a.z - b.z) >= 13) signalNodes.add(id);
    }
  }
  const dayNight = createDayNightCycle();
  const world = {
    isCity: true, map, signalNodes, cityElapsed: 0, bounds: map.bounds, dayNight, colliders: [], vaultables: [],
    trafficSignals: [], roadSegmentsForMap: [], waypoints: [...map.districts], activeWaypointIndex: 1,
    wetness: 0.62, targetWetness: 0.62, wetnessModeIndex: 1, timeOfDay: 17.7,
    wetnessModes: [{ label: 'DRY', target: 0.06 }, { label: 'DAMP', target: 0.62 }, { label: 'PUDDLES', target: 0.96 }],
    wetUniforms: { uSunDir: { value: new THREE.Vector3(-0.78, 0.24, -0.57).normalize() },
      uWetness: { value: 0.62 }, uTime: { value: 0 } },
    thunderFlash: 0, dayNightLabel: 'GOLDEN HOUR',
  };
  const sun = new THREE.DirectionalLight(0xffbd7a, 1.95);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  Object.assign(sun.shadow.camera, { left: -100, right: 100, top: 100, bottom: -100, near: 10, far: 380 });
  sun.shadow.camera.updateProjectionMatrix(); sun.shadow.bias = -0.0005;
  const hemi = new THREE.HemisphereLight(0xb5d9ed, 0xc39778, 0.7);
  scene.add(sun, sun.target, hemi);
  world.sunLight = sun; world.hemiLight = hemi;
  // A fixed pool of local lights illuminates nearby surfaces without adding a
  // light for every lamp in the city.
  const localLights = Array.from({ length: 3 }, () => {
    const light = new THREE.PointLight(0xffc783, 0, 19, 2); scene.add(light); return light;
  });
  let nextLightUpdate = -1;
  scene.fog = new THREE.FogExp2(0xdab49a, 0.0015);
  scene.background = new THREE.Color(0xdab49a);
  const sky = new THREE.Mesh(new THREE.SphereGeometry(440, 24, 16), new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false,
    uniforms: { sunDir: world.wetUniforms.uSunDir, night: { value: 0 }, uTime: world.wetUniforms.uTime,
      uWetness: world.wetUniforms.uWetness, uClouds: { value: 1 } },
    vertexShader: `varying vec3 dir; void main(){ dir=position; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0); }`,
    fragmentShader: `varying vec3 dir; uniform vec3 sunDir; uniform float night;
      uniform float uTime; uniform float uWetness; uniform float uClouds;
      ${SKY_CLOUD_GLSL}
      void main(){ vec3 d=normalize(dir); float h=clamp(d.y,0.0,1.0);
      vec3 c=mix(vec3(0.95,0.62,0.39),vec3(0.12,0.40,0.72),smoothstep(0.0,0.8,h));
      c+=vec3(1.0,0.72,0.4)*pow(max(dot(d,sunDir),0.0),35.0)*0.7;
      float cloud = uClouds > 0.0 ? skyClouds(d, uTime) * uClouds : 0.0;
      c=mix(c, mix(vec3(1.0,0.82,0.67),vec3(0.53,0.55,0.63),uWetness),cloud*(0.32+uWetness*0.3));
      c=mix(c,mix(vec3(0.045,0.06,0.12),vec3(0.008,0.015,0.04),h),night);
      gl_FragColor=vec4(c,1.0); }`
  }));
  scene.add(sky);
  world.skyMesh = sky;
  world.environmentTarget = bakeCityEnvironment(scene, renderer);
  const groundMap = createLandscapeTexture();
  groundMap.repeat.set(3000 / 32, 3000 / 32);
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(3000, 3000),
    new THREE.MeshStandardMaterial({ map: groundMap, roughness: 1 }));
  ground.rotation.x = -Math.PI / 2; ground.position.y = -0.12; ground.receiveShadow = true; scene.add(ground);
  const roadSurface = createCityRoadMaterial(), roadMat = roadSurface.material;
  const sidewalkMat = createPavingMaterial();
  const markingMat = new THREE.MeshStandardMaterial({ color: 0xd7cda8, side: THREE.DoubleSide });
  const concreteMat = new THREE.MeshStandardMaterial({ color: 0x89867f, roughness: 0.95, side: THREE.DoubleSide });
  const roofMat = new THREE.MeshStandardMaterial({ color: 0x807a70, roughness: 0.95 });
  const boxGeo = new THREE.BoxGeometry(1, 1, 1);
  const heritageMat = new THREE.MeshStandardMaterial({ color: 0xb47b58, roughness: 0.9 });
  const tiles = new Map();
  const footprintBoxes = data.buildings.map(([height, type, points]) => {
    const xs = points.map(p => p[0]), zs = points.map(p => p[1]);
    return { height, type, points, minX: Math.min(...xs), maxX: Math.max(...xs), minZ: Math.min(...zs), maxZ: Math.max(...zs) };
  });
  const landmarks = locateLandmarks(map, footprintBoxes);
  function makeTile(tx, tz) {
    const group = new THREE.Group(), owned = [], colliders = [], models = [];
    const x0 = tx * TILE, z0 = tz * TILE;
    const local = map.nearby(x0 + TILE / 2, z0 + TILE / 2, TILE);
    const parked = parking(tx, tz, TILE, local);
    group.add(parked.group); colliders.push(...parked.colliders);
    const nearbyFootprints = footprintBoxes.filter(b => b.minX < x0 + TILE + 12 && b.maxX > x0 - 12 &&
      b.minZ < z0 + TILE + 12 && b.maxZ > z0 - 12);
    const streetDetails = details.makeTile(tx, tz, TILE, map, local, [...nearbyFootprints, ...parked.colliders]);
    group.add(streetDetails.group);
    for (const island of map.roundabouts) if (Math.floor(island.x / TILE) === tx && Math.floor(island.z / TILE) === tz)
      colliders.push({ minX: island.x - island.radius, maxX: island.x + island.radius,
        minZ: island.z - island.radius, maxZ: island.z + island.radius, maxY: 0.45 });
    const buildingTile = buildingDetails.createTile();
    const plantedAround = [...nearbyFootprints, ...parked.colliders, ...streetDetails.fixtures.map(p => ({
      minX: p.x - 2.5, maxX: p.x + 2.5, minZ: p.z - 2.5, maxZ: p.z + 2.5,
    }))];
    for (const site of landmarks) plantedAround.push({ minX: site.x - site.radius, maxX: site.x + site.radius,
      minZ: site.z - site.radius, maxZ: site.z + site.radius });
    function ribbon(widthExtra, y, material) {
      const vertices = [], indices = [];
      for (const s of local) {
        const mx = (s.a.x + s.b.x) / 2, mz = (s.a.z + s.b.z) / 2;
        if (Math.floor(mx / TILE) !== tx || Math.floor(mz / TILE) !== tz) continue;
        const dx = s.b.x - s.a.x, dz = s.b.z - s.a.z, len = Math.hypot(dx, dz);
        const nx = -dz / len * (s.width / 2 + widthExtra), nz = dx / len * (s.width / 2 + widthExtra);
        const i = vertices.length / 3;
        const ay = y + map.heightAt(s, s.a.x, s.a.z), by = y + map.heightAt(s, s.b.x, s.b.z);
        vertices.push(s.a.x + nx, ay, s.a.z + nz, s.a.x - nx, ay, s.a.z - nz,
          s.b.x + nx, by, s.b.z + nz, s.b.x - nx, by, s.b.z - nz);
        indices.push(i, i + 2, i + 1, i + 2, i + 3, i + 1);
      }
      if (!vertices.length) return;
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.Float32BufferAttribute(vertices, 3));
      const uv = [];
      for (let i = 0; i < vertices.length; i += 3) uv.push(vertices[i] / 16, vertices[i + 2] / 16);
      geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
      geo.setIndex(indices); geo.computeVertexNormals(); owned.push(geo);
      const mesh = new THREE.Mesh(geo, material); mesh.receiveShadow = true; group.add(mesh);
    }
    ribbon(2, -0.015, sidewalkMat); ribbon(0, 0.025, roadMat);
    const deckVertices = [], deckIndices = [];
    for (const s of local) {
      const mx = (s.a.x + s.b.x) / 2, mz = (s.a.z + s.b.z) / 2;
      if (!s.bridge || Math.floor(mx / TILE) !== tx || Math.floor(mz / TILE) !== tz) continue;
      const dx = s.b.x - s.a.x, dz = s.b.z - s.a.z, len = Math.hypot(dx, dz);
      const nx = -dz / len * (s.width / 2 + 2), nz = dx / len * (s.width / 2 + 2);
      const ay = map.heightAt(s, s.a.x, s.a.z), by = map.heightAt(s, s.b.x, s.b.z);
      for (const side of [-1, 1]) {
        const i = deckVertices.length / 3;
        deckVertices.push(s.a.x + nx * side, ay - 0.015, s.a.z + nz * side,
          s.a.x + nx * side, ay - 0.75, s.a.z + nz * side,
          s.b.x + nx * side, by - 0.015, s.b.z + nz * side,
          s.b.x + nx * side, by - 0.75, s.b.z + nz * side);
        deckIndices.push(i, i + 1, i + 2, i + 2, i + 1, i + 3);
      }
    }
    if (deckVertices.length) {
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.Float32BufferAttribute(deckVertices, 3));
      geo.setIndex(deckIndices); geo.computeVertexNormals(); owned.push(geo);
      group.add(new THREE.Mesh(geo, concreteMat));
    }
    const paintVertices = [], paintIndices = [];
    for (const s of local) {
      const mx = (s.a.x + s.b.x) / 2, mz = (s.a.z + s.b.z) / 2;
      if (Math.floor(mx / TILE) !== tx || Math.floor(mz / TILE) !== tz) continue;
      const dx = s.b.x - s.a.x, dz = s.b.z - s.a.z, len = Math.hypot(dx, dz);
      const nx = -dz / len * 0.08, nz = dx / len * 0.08;
      for (let d = 2; d + 2 < len; d += s.kind === 'local' ? 16 : 9) {
        const ax = s.a.x + dx * d / len, az = s.a.z + dz * d / len;
        const bx = s.a.x + dx * (d + 2.5) / len, bz = s.a.z + dz * (d + 2.5) / len;
        const i = paintVertices.length / 3;
        const ay = 0.04 + map.heightAt(s, ax, az), by = 0.04 + map.heightAt(s, bx, bz);
        paintVertices.push(ax + nx, ay, az + nz, ax - nx, ay, az - nz,
          bx + nx, by, bz + nz, bx - nx, by, bz - nz);
        paintIndices.push(i, i + 2, i + 1, i + 2, i + 3, i + 1);
      }
    }
    if (paintVertices.length) {
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.Float32BufferAttribute(paintVertices, 3));
      geo.setIndex(paintIndices); geo.computeVertexNormals(); owned.push(geo);
      group.add(new THREE.Mesh(geo, markingMat));
    }
    for (const site of landmarks) {
      if (Math.floor(site.x / TILE) !== tx || Math.floor(site.z / TILE) !== tz) continue;
      const model = buildLandmark(site); models.push(model); group.add(model.group);
      colliders.push({ minX: site.x - site.radius, maxX: site.x + site.radius,
        minZ: site.z - site.radius, maxZ: site.z + site.radius, maxY: 40 });
    }
    const actual = footprintBoxes.filter(b => b.minX < x0 + TILE && b.maxX >= x0 && b.minZ < z0 + TILE && b.maxZ >= z0);
    for (const b of actual) {
      // Assign each footprint to one tile even if it crosses a boundary.
      if (Math.floor((b.minX + b.maxX) / 2 / TILE) !== tx || Math.floor((b.minZ + b.maxZ) / 2 / TILE) !== tz) continue;
      const shape = new THREE.Shape();
      b.points.forEach(([x, z], i) => i ? shape.lineTo(x, -z) : shape.moveTo(x, -z)); shape.closePath();
      const geo = new THREE.ExtrudeGeometry(shape, { depth: b.height, bevelEnabled: false });
      geo.rotateX(-Math.PI / 2); owned.push(geo);
      const pos = geo.getAttribute('position'), normal = geo.getAttribute('normal'), uv = geo.getAttribute('uv');
      for (let i = 0; i < pos.count; i++) {
        const horizontal = Math.abs(normal.getX(i)) > Math.abs(normal.getZ(i)) ? pos.getZ(i) : pos.getX(i);
        uv.setXY(i, horizontal / 12, pos.getY(i) / 12);
      }
      const walled = map.project(31.59, 74.315);
      const historic = Math.hypot(b.minX - walled.x, b.minZ - walled.z) < 2000;
      const district = map.districts.reduce((best, p) =>
        Math.hypot(p.center.x - b.minX, p.center.z - b.minZ) < Math.hypot(best.center.x - b.minX, best.center.z - b.minZ) ? p : best);
      buildingTile.polygon(b.points, b.height, historic);
      const style = historic ? 'heritage' : district.type === 'residential' ? 'residential' : 'commercial';
      const mesh = new THREE.Mesh(geo, [historic ? heritageMat : roofMat, facades.materials[style]]);
      mesh.castShadow = true; mesh.receiveShadow = true; group.add(mesh);
      colliders.push({ ...b, maxY: b.height });
    }
    const matrices = [], colors = [], styles = [], roofs = [];
    const palette = [0xc6a988, 0xd1bd9f, 0xb78b75, 0xc4b7a3, 0xb1aca0, 0xd4c6b1];
    const matrix = new THREE.Matrix4(), q = new THREE.Quaternion();
    for (let gx = 0; gx < 10; gx++) for (let gz = 0; gz < 10; gz++) {
      const ix = tx * 10 + gx, iz = tz * 10 + gz;
      if (random(ix, iz, 1) < 0.22) continue;
      const x = x0 + (gx + 0.5) * TILE / 10, z = z0 + (gz + 0.5) * TILE / 10;
      const w = 8 + random(ix, iz, 2) * 9, d = 8 + random(ix, iz, 3) * 9;
      const radius = Math.hypot(w, d) / 2;
      if (landmarks.some(s => Math.hypot(s.x - x, s.z - z) < s.radius + radius)) continue;
      let roadD = Infinity, clear = true, roadPoint = null;
      for (const s of local) {
        const distance = segmentDistance(x, z, s);
        if (distance < roadD) {
          roadD = distance;
          const dx = s.b.x - s.a.x, dz = s.b.z - s.a.z;
          const t = Math.max(0, Math.min(1, ((x - s.a.x) * dx + (z - s.a.z) * dz) / (dx * dx + dz * dz)));
          roadPoint = { x: s.a.x + t * dx, z: s.a.z + t * dz };
        }
        if (distance < s.width / 2 + radius + 2) { clear = false; break; }
      }
      if (!clear || roadD > 65 || actual.some(b => x + radius > b.minX && x - radius < b.maxX && z + radius > b.minZ && z - radius < b.maxZ)) continue;
      const district = map.districts.reduce((best, p) =>
        Math.hypot(p.center.x - x, p.center.z - z) < Math.hypot(best.center.x - x, best.center.z - z) ? p : best);
      const floors = district.type === 'commercial' ? 10 : district.type === 'heritage' ? 3 : 6;
      const plot = { minX: x - w / 2, maxX: x + w / 2, minZ: z - d / 2, maxZ: z + d / 2 };
      plantedAround.push(plot);
      if (random(ix, iz, 9) < 0.045) { buildingTile.park(x, z, w, d); continue; }
      const h = 4 + Math.floor(random(ix, iz, 4) ** 2 * floors) * 3;
      matrix.compose(new THREE.Vector3(x, h / 2, z), q, new THREE.Vector3(w, h, d));
      matrices.push(matrix.clone()); colors.push(new THREE.Color(palette[Math.floor(random(ix, iz, 5) * palette.length)]));
      styles.push(district.type === 'heritage' ? 'heritage' : district.type === 'residential' ? 'residential' : 'commercial');
      matrix.compose(new THREE.Vector3(x, h + 0.12, z), q, new THREE.Vector3(w + 0.25, 0.24, d + 0.25));
      roofs.push(matrix.clone());
      if (roadPoint) buildingTile.building(x, z, w, d, h + 0.24, roadPoint.x, roadPoint.z, district.type, random(ix, iz, 6));
      colliders.push({ minX: x - w / 2, maxX: x + w / 2, minZ: z - d / 2, maxZ: z + d / 2, maxY: h });
    }
    if (matrices.length) {
      for (const [style, material] of Object.entries(facades.materials)) {
        const ids = styles.map((s, i) => s === style ? i : -1).filter(i => i >= 0);
        if (!ids.length) continue;
        const buildings = new THREE.InstancedMesh(boxGeo, material, ids.length);
        ids.forEach((id, i) => { buildings.setMatrixAt(i, matrices[id]); buildings.setColorAt(i, colors[id]); });
        buildings.castShadow = true; buildings.receiveShadow = true; group.add(buildings);
      }
      const roof = new THREE.InstancedMesh(boxGeo, roofMat, roofs.length);
      roofs.forEach((m, i) => roof.setMatrixAt(i, m)); group.add(roof);
    }
    const buildingGroup = buildingTile.finish();
    group.add(buildingGroup);
    const planted = landscape(tx, tz, TILE, local, plantedAround);
    group.add(planted.group); colliders.push(...planted.colliders);
    scene.add(group);
    return { group, owned, colliders, models, streetDetails, buildingGroup, centerX: x0 + TILE / 2, centerZ: z0 + TILE / 2 };
  }
  let lastTile = '', pendingTiles = [];
  let colliderCells = new Map();
  const colliderCellSize = 32;
  world.getCollidersNear = (x, z, radius = 2) => {
    const found = new Set();
    for (let i = Math.floor((x - radius) / colliderCellSize); i <= Math.floor((x + radius) / colliderCellSize); i++)
      for (let j = Math.floor((z - radius) / colliderCellSize); j <= Math.floor((z + radius) / colliderCellSize); j++)
        for (const box of colliderCells.get(i + ',' + j) || []) found.add(box);
    return found;
  };
  function stream(focus) {
    const tx = Math.floor(focus.x / TILE), tz = Math.floor(focus.z / TILE), current = tileKey(tx, tz);
    let changed = false;
    if (current !== lastTile) {
      lastTile = current;
      const keep = new Set();
      pendingTiles = [];
      for (let x = tx - 2; x <= tx + 2; x++) for (let z = tz - 2; z <= tz + 2; z++) {
        const k = tileKey(x, z); keep.add(k);
        if (!tiles.has(k)) pendingTiles.push({ x, z, k });
      }
      pendingTiles.sort((a, b) =>
        Math.hypot(a.x * TILE + TILE / 2 - focus.x, a.z * TILE + TILE / 2 - focus.z) -
        Math.hypot(b.x * TILE + TILE / 2 - focus.x, b.z * TILE + TILE / 2 - focus.z));
      // The occupied tile must exist before physics runs, including after fast travel.
      const here = pendingTiles.findIndex(t => t.k === current);
      if (here >= 0) {
        const [t] = pendingTiles.splice(here, 1);
        tiles.set(t.k, makeTile(t.x, t.z)); changed = true;
      }
      for (const [k, tile] of tiles) if (!keep.has(k)) {
        scene.remove(tile.group); tile.owned.forEach(g => g.dispose()); tile.models.forEach(m => m.dispose());
        tile.group.traverse(o => { if (o.isInstancedMesh) o.dispose(); });
        tiles.delete(k); changed = true;
      }
    }
    // Spread neighbouring tile generation across frames to avoid large stalls.
    if (pendingTiles.length) {
      const t = pendingTiles.shift();
      tiles.set(t.k, makeTile(t.x, t.z)); changed = true;
    }
    if (!changed) return;
    world.colliders = [...tiles.values()].flatMap(t => t.colliders);
    colliderCells = new Map();
    for (const box of world.colliders) {
      for (let i = Math.floor(box.minX / colliderCellSize); i <= Math.floor(box.maxX / colliderCellSize); i++)
        for (let j = Math.floor(box.minZ / colliderCellSize); j <= Math.floor(box.maxZ / colliderCellSize); j++) {
          const key = i + ',' + j;
          if (!colliderCells.has(key)) colliderCells.set(key, []);
          colliderCells.get(key).push(box);
        }
    }
  }
  world.getSurfaceAt = (x, z, y = 0) => {
    let road = false, height = 0, surface = null, best = Infinity;
    for (const s of map.nearby(x, z, 24)) {
      const d = segmentDistance(x, z, s);
      if (d > s.width / 2) continue;
      const h = map.heightAt(s, x, z);
      if (Math.abs(y - h) < 1.8 && Math.abs(y - h) < best) {
        road = true; height = h; surface = s; best = Math.abs(y - h);
      }
    }
    const surfaceType = road ? (world.wetness > 0.48 ? 'wet' : 'asphalt') : 'concrete';
    const normal = new THREE.Vector3(0, 1, 0);
    if (surface?.bridge) {
      const a = map.nodes[surface.ai], b = map.nodes[surface.bi], dx = b.x - a.x, dz = b.z - a.z;
      const slope = (map.nodeHeights[surface.bi] - map.nodeHeights[surface.ai]) / (dx * dx + dz * dz);
      normal.set(-slope * dx, 1, -slope * dz).normalize();
    }
    return { y: road ? height + 0.025 : 0, normal, surfaceType,
      grip: surfaceType === 'wet' ? 0.72 : road ? 1 : 0.94 };
  };
  world.getSpeedZone = (x, z) => {
    const near = map.nearby(x, z, 80);
    let best, d = Infinity;
    for (const s of near) { const n = segmentDistance(x, z, s); if (n < d) { best = s; d = n; } }
    return { name: best?.name || 'LAHORE', limit: best?.kind === 'motorway' ? 75 : best?.kind === 'trunk' ? 55 : 40 };
  };
  world.cycleWetness = () => {
    world.wetnessModeIndex = (world.wetnessModeIndex + 1) % world.wetnessModes.length;
    const mode = world.wetnessModes[world.wetnessModeIndex]; world.targetWetness = mode.target; return mode;
  };
  world.fastForwardTime = (hours = 4) => {
    world.timeOfDay = ((world.timeOfDay + hours) % 24 + 24) % 24;
    return dayNight.update(world.timeOfDay);
  };
  world.advanceWaypoint = () => {
    world.activeWaypointIndex = (world.activeWaypointIndex + 1) % world.waypoints.length;
    return world.waypoints[world.activeWaypointIndex];
  };
  world.update = (dt, elapsed, focus) => {
    if (!focus) return;
    world.wetUniforms.uTime.value = elapsed;
    world.wetUniforms.uWetness.value = world.wetness;
    stream(focus);
    world.cityElapsed = elapsed;
    const dn = dayNight.update(world.timeOfDay);
    world.nightFactor = dn.night;
    facades.updateNight(dn.night);
    buildingDetails.updateNight(dn.night);
    details.updateNight(dn.night, world.wetness);
    if (dn.night > 0 && (elapsed >= nextLightUpdate || elapsed < nextLightUpdate - 0.5)) {
      const lamps = [...tiles.values()].flatMap(t => t.streetDetails.lamps)
        .sort((a, b) => Math.hypot(a.x - focus.x, a.z - focus.z) - Math.hypot(b.x - focus.x, b.z - focus.z));
      localLights.forEach((light, i) => {
        const lamp = lamps[i];
        if (lamp) light.position.set(lamp.x, lamp.y - 0.2, lamp.z);
        light.intensity = lamp ? dn.night * 85 : 0;
      });
      nextLightUpdate = elapsed + 0.4;
    }
    if (dn.night === 0) localLights.forEach(light => { light.intensity = 0; });
    for (const tile of tiles.values()) {
      for (const model of tile.models) model.updateNight(dn.night);
      tile.streetDetails.group.visible = Math.hypot(tile.centerX - focus.x, tile.centerZ - focus.z) < (world.detailDistance || 105) + TILE * 0.72;
      tile.buildingGroup.visible = tile.streetDetails.group.visible;
      if (tile.streetDetails.group.visible) tile.streetDetails.update(elapsed);
    }
    world.dayNightLabel = dn.label; world.wetUniforms.uSunDir.value.copy(dn.sunDir);
    world.wetness = THREE.MathUtils.lerp(world.wetness, world.targetWetness, Math.min(1, dt * 0.9));
    world.thunderFlash = Math.max(0, world.thunderFlash - dt * 2.5);
    sun.color.copy(dn.sunColor); sun.intensity = dn.sunIntensity + world.thunderFlash * 3.5;
    sun.position.set(focus.x + dn.sunDir.x * 140, Math.max(25, dn.sunDir.y * 140), focus.z + dn.sunDir.z * 140);
    sun.target.position.set(focus.x, 0, focus.z); sun.target.updateMatrixWorld();
    hemi.color.copy(dn.skyColor); hemi.groundColor.copy(dn.groundColor); hemi.intensity = dn.hemiIntensity * 1.65;
    sky.position.set(focus.x, 0, focus.z); sky.material.uniforms.night.value = dn.night;
    ground.position.x = focus.x; ground.position.z = focus.z;
    groundMap.offset.set(focus.x / 32, -focus.z / 32);
    scene.background.copy(dn.skyColor); scene.fog.color.copy(dn.skyColor);
    roadSurface.update(world.wetness);
    if (scene.environment) scene.environmentIntensity = 0.72 - dn.night * 0.38;
  };
  const spawn = world.waypoints[0];
  world.update(0, 0, spawn);
  return world;
}
