import * as THREE from 'three';
import { buildCityTrafficVehicle } from './city-vehicles.js';
import { signalIsGreen } from './lahore-street-details.js';
import { footprintContact, trafficPose } from './traffic-motion.js';
import { createHeadlightProjection } from './headlight-projection.js';
import { createVehicleDeformation } from './vehicle-deformation.js';

const TYPES = [
  { type: 'sedan', len: 4.6, w: 1.96, h: 0.78, cabH: 0.62, cabL: 2.5 },
  { type: 'rickshaw', len: 2.6, w: 1.38, h: 0.76, cabH: 0.98, cabL: 1.85 },
  { type: 'suv', len: 4.9, w: 2.08, h: 0.96, cabH: 0.74, cabL: 3.1 },
  { type: 'bus', len: 9.2, w: 2.4, h: 2.5, cabH: 0, cabL: 0 },
  { type: 'taxi', len: 4.6, w: 1.96, h: 0.78, cabH: 0.62, cabL: 2.5 },
  { type: 'van', len: 4.5, w: 1.9, h: 1.9, cabH: 0, cabL: 0 },
  { type: 'bike', len: 1.8, w: 0.7, h: 1.5, cabH: 0, cabL: 0 },
];
const STEP = 1 / 20;
const edgeKey = (a, b) => a < b ? a + ',' + b : b + ',' + a;
const angleDelta = (a, b) => Math.atan2(Math.sin(b - a), Math.cos(b - a));
const shape = (car, p = car.pos, heading = car.heading) => ({
  x: p.x, z: p.z, heading, halfLen: car.halfLen, halfW: car.halfW,
});
const lowBox = new THREE.BoxGeometry(1, 1, 1);
const lowPaint = new Map();
const lowGlass = new THREE.MeshStandardMaterial({ color: 0x263e4b, roughness: 0.24, metalness: 0.25 });
function addTrafficLod(mesh, spec, color) {
  const detail = new THREE.Group();
  for (const child of [...mesh.group.children]) detail.add(child);
  mesh.group.add(detail);
  const low = new THREE.Group();
  if (!lowPaint.has(color)) lowPaint.set(color, new THREE.MeshStandardMaterial({ color, roughness: 0.3, metalness: 0.35 }));
  function box(mat, x, y, z, w, h, d) {
    const part = new THREE.Mesh(lowBox, mat);
    part.position.set(x, y, z); part.scale.set(w, h, d); low.add(part);
  }
  const paint = lowPaint.get(color);
  box(paint, 0, 0.35 + spec.h / 2, 0, spec.w, spec.h, spec.len);
  if (spec.cabH) box(lowGlass, 0, 0.35 + spec.h + spec.cabH / 2, -0.12,
    spec.w * 0.74, spec.cabH, spec.cabL);
  box(mesh.headMat, 0, 0.75, spec.len / 2 + 0.02, spec.w * 0.78, 0.12, 0.04);
  box(mesh.brakeMat, 0, 0.75, -spec.len / 2 - 0.02, spec.w * 0.78, 0.12, 0.04);
  mesh.group.add(low);
  return { detail, low };
}

export function createLahoreTraffic(scene, world) {
  const map = world.map, cars = [], connected = new Set(map.component), widths = new Map();
  for (const s of map.segments) widths.set(edgeKey(s.ai, s.bi), s.width);
  const colors = [0x347c90, 0x1da06c, 0xc5b6a0, 0x258b75, 0xb65343];
  for (let id = 0; id < 24; id++) {
    const spec = TYPES[id % TYPES.length];
    const color = spec.type === 'taxi' ? 0xd5a938 : colors[id % colors.length];
    const mesh = buildCityTrafficVehicle(color, spec);
    const lod = addTrafficLod(mesh, spec, color);
    const beam = createHeadlightProjection(mesh.group, spec.len / 2 + 0.1);
    mesh.group.visible = false; scene.add(mesh.group);
    cars.push({ id, type: spec.type, halfLen: spec.len / 2, halfW: spec.w / 2, mesh,
      lod, beam, damage: { front: 0, rear: 0, left: 0, right: 0 }, pos: new THREE.Vector3(), previous: new THREE.Vector3(), heading: 0, previousHeading: 0,
      speed: 0, cursor: null, from: -1, wheelPhase: 0 });
  }
  function chooseNext(from, to) {
    const choices = map.driveAdjacency[to].filter(([id]) => id !== from);
    return choices.length ? choices[Math.floor(Math.random() * choices.length)][0] : -1;
  }
  function length(a, b) {
    return Math.hypot(map.nodes[b].x - map.nodes[a].x, map.nodes[b].z - map.nodes[a].z);
  }
  function advance(cursor, amount) {
    const c = { ...cursor, distance: cursor.distance + amount };
    let guard = 0;
    while (c.distance >= length(c.from, c.to) && guard++ < 12) {
      if (c.next < 0) return null;
      c.distance -= length(c.from, c.to);
      c.prev = c.from; c.from = c.to; c.to = c.next; c.next = chooseNext(c.from, c.to);
    }
    return c;
  }
  function blocked(pose, car, player, padding = 0.22) {
    for (const other of cars) {
      if (other === car || !other.cursor || Math.abs(other.pos.y - pose.y) > 2) continue;
      if (Math.hypot(other.pos.x - pose.x, other.pos.z - pose.z) > car.halfLen + other.halfLen + 2) continue;
      if (footprintContact(shape(car, pose, pose.heading), shape(other), padding)) return true;
    }
    return player && Math.abs(player.pos.y - pose.y) < 2 &&
      footprintContact(shape(car, pose, pose.heading), {
        x: player.pos.x, z: player.pos.z, heading: player.heading, halfLen: 2.35, halfW: 1.07,
      }, padding);
  }
  function spawn(car, focus, player) {
    if (car.damageVisual) {
      car.damage = { front: 0, rear: 0, left: 0, right: 0 };
      car.damageVisual.update(car.damage);
    }
    const candidates = map.nearby(focus.x, focus.z, 420).filter(s =>
      connected.has(s.ai) && Math.hypot((s.a.x + s.b.x) / 2 - focus.x, (s.a.z + s.b.z) / 2 - focus.z) < 420 &&
      Math.hypot((s.a.x + s.b.x) / 2 - focus.x, (s.a.z + s.b.z) / 2 - focus.z) > 75);
    for (let attempt = 0; attempt < 12 && candidates.length; attempt++) {
      const s = candidates[Math.floor(Math.random() * candidates.length)];
      const reverse = s.direction === -1 || (s.direction === 0 && Math.random() < 0.5);
      const from = reverse ? s.bi : s.ai, to = reverse ? s.ai : s.bi;
      const a = map.nodes[from], b = map.nodes[to], len = length(from, to);
      if (len < 0.1) continue;
      const mx = (s.a.x + s.b.x) / 2, mz = (s.a.z + s.b.z) / 2;
      const distance = Math.max(0, Math.min(len, ((mx - a.x) * (b.x - a.x) + (mz - a.z) * (b.z - a.z)) / len));
      const cursor = { prev: -1, from, to, next: chooseNext(from, to), distance };
      const p = trafficPose(map, cursor, widths);
      if (blocked(p, car, player, 1.2)) continue;
      car.cursor = cursor; car.from = from; car.speed = 3 + Math.random() * 4;
      car.pos.set(p.x, p.y, p.z); car.previous.copy(car.pos);
      car.heading = car.previousHeading = p.heading; car.mesh.group.visible = true;
      return;
    }
  }
  function tick(focus, player) {
    for (const car of cars) {
      if (car.cursor && Math.hypot(car.pos.x - focus.x, car.pos.z - focus.z) > 650) {
        car.cursor = null; car.from = -1; car.mesh.group.visible = false;
      }
      if (!car.cursor) spawn(car, focus, player);
    }
    // Resolve in a stable order. Later vehicles see earlier vehicles' new positions.
    for (const car of cars) {
      if (!car.cursor) continue;
      car.previous.copy(car.pos); car.previousHeading = car.heading;
      const c = car.cursor, remaining = length(c.from, c.to) - c.distance;
      let target = car.type === 'bus' ? 7 : 10;
      if (world.signalNodes.has(c.to) && !signalIsGreen(c.to, c.from, map.nodes, world.cityElapsed)) {
        target = Math.min(target, Math.sqrt(7 * Math.max(0, remaining - car.halfLen - 5)));
      }
      for (const distance of [2, 5, 9, 15]) {
        const p = trafficPose(map, c, widths, distance);
        const future = shape(car, p, p.heading);
        if (player && Math.abs(p.y - player.pos.y) < 2 && footprintContact(future, {
          x: player.pos.x, z: player.pos.z, heading: player.heading, halfLen: 2.35, halfW: 1.07,
        }, 0.5)) target = Math.min(target, Math.sqrt(7 * Math.max(0, distance - 2)));
        for (const other of cars) {
          if (other === car || !other.cursor || Math.abs(other.pos.y - p.y) > 2 ||
              Math.hypot(other.pos.x - p.x, other.pos.z - p.z) > 18) continue;
          const ahead = trafficPose(map, other.cursor, widths, other.speed * distance / Math.max(3, car.speed));
          const sameDirection = Math.abs(angleDelta(p.heading, ahead.heading)) < 0.7;
          if ((sameDirection || other.id < car.id) && footprintContact(future, shape(other, ahead, ahead.heading), 0.4)) {
            target = Math.min(target, Math.sqrt(7 * Math.max(0, distance - 2)));
          }
        }
      }
      for (const box of world.getCollidersNear?.(car.pos.x, car.pos.z, 16) || []) {
        if (!box.parked) continue;
        const dx = (box.minX + box.maxX) / 2 - car.pos.x, dz = (box.minZ + box.maxZ) / 2 - car.pos.z;
        const forward = dx * Math.sin(car.heading) + dz * Math.cos(car.heading);
        const side = Math.abs(dx * Math.cos(car.heading) - dz * Math.sin(car.heading));
        if (forward > 0 && side < car.halfW + 1.2)
          target = Math.min(target, Math.sqrt(7 * Math.max(0, forward - car.halfLen - 3)));
      }
      car.speed = Math.max(0, Math.min(target, car.speed + 2.2 * STEP));
      const next = advance(c, car.speed * STEP);
      if (!next) { car.cursor = null; car.from = -1; car.mesh.group.visible = false; continue; }
      const p = trafficPose(map, next, widths);
      if (blocked(p, car, player)) { car.speed = 0; continue; }
      car.cursor = next; car.from = next.from; car.pos.set(p.x, p.y, p.z); car.heading = p.heading;
      car.wheelPhase += car.speed * STEP / 0.35;
    }
  }
  let accumulator = STEP;
  function update(dt, playerPos, vehiclePos, _speed, _frustum, playerVehicle) {
    const focus = playerPos || vehiclePos;
    if (!focus) return;
    accumulator += Math.min(0.15, Math.max(0, dt));
    while (accumulator >= STEP) { tick(focus, playerVehicle); accumulator -= STEP; }
    const alpha = Math.min(1, accumulator / STEP);
    const night = world.nightFactor ?? 0;
    for (const car of cars) {
      if (!car.cursor) continue;
      car.mesh.group.position.lerpVectors(car.previous, car.pos, alpha);
      car.mesh.group.rotation.y = car.previousHeading + angleDelta(car.previousHeading, car.heading) * alpha;
      const distance = Math.hypot(car.pos.x - focus.x, car.pos.z - focus.z);
      car.mesh.group.visible = distance < 300;
      car.lod.detail.visible = distance < 95;
      car.lod.low.visible = distance >= 95;
      car.beam.visible = night > 0.25 && distance < 90;
      car.mesh.headMat.emissiveIntensity = night > 0.25 ? 3 : 0.45;
      car.mesh.brakeMat.emissiveIntensity = car.speed < 1 ? 2.8 : 0.7;
      if (car.lod.detail.visible) for (const wheel of car.mesh.wheels || []) wheel.rotation.x = car.wheelPhase;
    }
  }
  world.trafficCars = cars;
  function applyBump(car, impulseX = 0, impulseZ = 0, impactSpeed = 0) {
    car.speed *= 0.35;
    if (impactSpeed < 3 || performance.now() - (car.lastImpact || 0) < 180) return;
    car.lastImpact = performance.now();
    const f = -(impulseX * Math.sin(car.heading) + impulseZ * Math.cos(car.heading));
    const r = -(impulseX * Math.cos(car.heading) - impulseZ * Math.sin(car.heading));
    const zone = Math.abs(f) >= Math.abs(r) ? (f > 0 ? 'front' : 'rear') : (r > 0 ? 'right' : 'left');
    car.damage[zone] = Math.min(1, car.damage[zone] + Math.min(0.8, impactSpeed * 0.055));
    if (!car.damageVisual) car.damageVisual = createVehicleDeformation(car.lod.detail, car.mesh.paintMat,
      car.halfW * 2, car.halfLen * 2, car.type === 'bus' ? 2.5 : 1);
    car.damageVisual.update(car.damage);
  }
  return { cars, update, applyBump };
}
