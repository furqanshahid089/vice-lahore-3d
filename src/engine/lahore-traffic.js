import * as THREE from 'three';
import { buildCityTrafficVehicle } from './city-vehicles.js';
import { signalIsGreen } from './lahore-street-details.js';

export function createLahoreTraffic(scene, world) {
  const map = world.map, cars = [];
  const types = [
    { type: 'sedan', len: 4.6, w: 1.96, h: 0.78, cabH: 0.62, cabL: 2.5 },
    { type: 'rickshaw', len: 2.6, w: 1.38, h: 0.76, cabH: 0.98, cabL: 1.85 },
    { type: 'suv', len: 4.9, w: 2.08, h: 0.96, cabH: 0.74, cabL: 3.1 },
    { type: 'bus', len: 9.2, w: 2.4, h: 2.5, cabH: 0, cabL: 0 },
    { type: 'taxi', len: 4.6, w: 1.96, h: 0.78, cabH: 0.62, cabL: 2.5 },
    { type: 'van', len: 4.5, w: 1.9, h: 1.9, cabH: 0, cabL: 0 },
    { type: 'bike', len: 1.8, w: 0.7, h: 1.5, cabH: 0, cabL: 0 },
  ];
  const colors = [0x347c90, 0x1da06c, 0xc5b6a0, 0x258b75, 0xb65343];
  const connected = new Set(map.component);
  const widths = new Map();
  const edgeKey = (a, b) => a < b ? a + ',' + b : b + ',' + a;
  for (const s of map.segments) widths.set(edgeKey(s.ai, s.bi), s.width);
  for (let i = 0; i < 24; i++) {
    const spec = types[i % types.length], mesh = buildCityTrafficVehicle(spec.type === 'taxi' ? 0xd5a938 : colors[i % colors.length], spec);
    mesh.group.visible = false; scene.add(mesh.group);
    cars.push({ type: spec.type, halfLen: spec.len / 2, halfW: spec.w / 2, mesh,
      pos: new THREE.Vector3(), heading: 0, speed: 0, from: -1, to: -1, t: 0, bumpVel: new THREE.Vector3() });
  }
  function spawn(car, focus) {
    const candidates = map.nearby(focus.x, focus.z, 420).filter(s =>
      connected.has(s.ai) && Math.hypot((s.a.x + s.b.x) / 2 - focus.x, (s.a.z + s.b.z) / 2 - focus.z) < 420 &&
      Math.hypot(s.a.x - focus.x, s.a.z - focus.z) > 45);
    if (!candidates.length) { car.mesh.group.visible = false; car.from = -1; return; }
    const s = candidates[Math.floor(Math.random() * candidates.length)];
    const reverse = s.direction === -1 || (s.direction === 0 && Math.random() < 0.5);
    car.from = reverse ? s.bi : s.ai; car.to = reverse ? s.ai : s.bi;
    car.t = Math.random(); car.speed = 5 + Math.random() * 7; car.bumpVel.set(0, 0, 0);
    car.mesh.group.visible = true;
  }
  function update(dt, playerPos, vehiclePos) {
    const focus = playerPos || vehiclePos;
    if (!focus) return;
    for (const car of cars) {
      if (car.from < 0 || Math.hypot(car.pos.x - focus.x, car.pos.z - focus.z) > 650) spawn(car, focus);
      if (car.from < 0) continue;
      let a = map.nodes[car.from], b = map.nodes[car.to];
      let length = Math.hypot(b.x - a.x, b.z - a.z);
      let target = car.type === 'bus' ? 8 : 12;
      if (world.signalNodes.has(car.to) && !signalIsGreen(car.to, car.from, map.nodes, world.cityElapsed)) {
        const remaining = Math.max(0, length * (1 - car.t) - car.halfLen - 5);
        target = Math.min(target, Math.sqrt(2 * 3.5 * remaining));
      }
      for (const obstacle of world.getCollidersNear?.(car.pos.x, car.pos.z, 18) || []) {
        if (!obstacle.parked) continue;
        const ox = (obstacle.minX + obstacle.maxX) / 2 - car.pos.x;
        const oz = (obstacle.minZ + obstacle.maxZ) / 2 - car.pos.z;
        const forward = ox * Math.sin(car.heading) + oz * Math.cos(car.heading);
        const side = Math.abs(ox * Math.cos(car.heading) - oz * Math.sin(car.heading));
        if (forward > 0 && side < car.halfW + 1.2)
          target = Math.min(target, Math.sqrt(7 * Math.max(0, forward - car.halfLen - 3)));
      }
      for (const other of cars) {
        if (other === car || other.from < 0) continue;
        const dx = other.pos.x - car.pos.x, dz = other.pos.z - car.pos.z;
        const forward = dx * Math.sin(car.heading) + dz * Math.cos(car.heading);
        const side = Math.abs(dx * Math.cos(car.heading) - dz * Math.sin(car.heading));
        if (forward > 0 && side < car.halfW + other.halfW + 0.3)
          target = Math.min(target, Math.sqrt(7 * Math.max(0, forward - car.halfLen - other.halfLen - 3)));
      }
      car.speed = THREE.MathUtils.lerp(car.speed, target, Math.min(1, dt * 2));
      car.t += car.speed * dt / Math.max(0.1, length);
      let guard = 0;
      while (car.t >= 1 && guard++ < 20) {
        car.t -= 1;
        const previous = car.from; car.from = car.to;
        const next = map.driveAdjacency[car.from].filter(([id]) => id !== previous);
        if (!next.length) { car.from = -1; car.mesh.group.visible = false; break; }
        car.to = next[Math.floor(Math.random() * next.length)][0];
        a = map.nodes[car.from]; b = map.nodes[car.to]; length = Math.hypot(b.x - a.x, b.z - a.z);
      }
      if (car.from < 0) continue;
      const dx = b.x - a.x, dz = b.z - a.z;
      const heading = Math.atan2(dx, dz);
      let turn = heading - car.heading;
      while (turn > Math.PI) turn -= Math.PI * 2;
      while (turn < -Math.PI) turn += Math.PI * 2;
      car.heading += turn * Math.min(1, dt * 7);
      car.bumpVel.multiplyScalar(Math.exp(-5 * dt));
      // Lahore traffic keeps left. Narrow streets use a smaller offset.
      const offset = -Math.min(3, (widths.get(edgeKey(car.from, car.to)) || 7) / 4);
      const height = map.nodeHeights[car.from] + (map.nodeHeights[car.to] - map.nodeHeights[car.from]) * car.t;
      car.pos.set(a.x + dx * car.t + Math.cos(heading) * offset + car.bumpVel.x,
        height + 0.04, a.z + dz * car.t - Math.sin(heading) * offset + car.bumpVel.z);
      car.mesh.group.position.copy(car.pos); car.mesh.group.rotation.y = car.heading;
      car.mesh.brakeMat.emissiveIntensity = target === 0 ? 2.8 : 0.7;
      car.mesh.headMat.emissiveIntensity = world.timeOfDay >= 19 || world.timeOfDay < 7 ? 3 : 0.45;
    }
  }
  world.trafficCars = cars;
  function applyBump(car, x, z) { car.bumpVel.x += x; car.bumpVel.z += z; car.speed *= 0.45; }
  return { cars, update, applyBump };
}
