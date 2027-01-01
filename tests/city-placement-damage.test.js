import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { roadsideClear, signalPlacement } from '../src/engine/roadside-placement.js';
import { createVehicleDeformation, deformVehiclePoint } from '../src/engine/vehicle-deformation.js';
import { createVehicleController } from '../src/engine/vehicle.js';

test('signals stay off crossing roads and avoid obstacles', () => {
  const own = { a: { x: 0, z: 0 }, b: { x: 0, z: 30 }, width: 8 };
  const cross = { a: { x: -30, z: 0 }, b: { x: 30, z: 0 }, width: 12 };
  const node = { x: 0, z: 0 }, approach = { x: 0, z: 30 };
  const p = signalPlacement(node, approach, 8, [own, cross], own, [], []);
  assert.ok(p && p.z >= 8);
  assert.equal(roadsideClear(0, 10, [own, cross], own), false);
  assert.equal(roadsideClear(p.x, p.z, [own, cross], own, [], [p]), false);
});

test('damage deforms the impacted end and repair restores original geometry', () => {
  const paint = new THREE.MeshStandardMaterial();
  const group = new THREE.Group(), original = new THREE.BoxGeometry(2, 1, 4);
  const mesh = new THREE.Mesh(original, paint); group.add(mesh);
  const visual = createVehicleDeformation(group, paint, 2, 4);
  const damage = { front: 1, rear: 0, left: 0, right: 0 };
  assert.ok(deformVehiclePoint(new THREE.Vector3(0, 0.7, 2), damage, 2, 4).z < 1.5);
  visual.update(damage);
  assert.notDeepEqual(mesh.geometry.attributes.position.array, original.attributes.position.array);
  visual.update({ front: 0, rear: 0, left: 0, right: 0 });
  assert.deepEqual(mesh.geometry.attributes.position.array, original.attributes.position.array);
});

test('a wall impact damages the vehicle and repair clears it', t => {
  const gradient = { addColorStop() {} };
  const context = { createRadialGradient: () => gradient, createLinearGradient: () => gradient,
    fillRect() {}, beginPath() {}, moveTo() {}, lineTo() {}, closePath() {}, fill() {} };
  const previous = globalThis.document;
  globalThis.document = { createElement: () => ({ getContext: () => context }) };
  t.after(() => { globalThis.document = previous; });
  const wall = { minX: -5, maxX: 5, minZ: 2.4, maxZ: 4, maxY: 5 };
  const world = { bounds: { minX: -100, maxX: 100, minZ: -100, maxZ: 100 },
    colliders: [wall], wetness: 0, getSurfaceAt: () => ({
      y: 0, normal: new THREE.Vector3(0, 1, 0), grip: 1, surfaceType: 'asphalt',
    }) };
  const particles = { emit() {}, emitSparks() {}, emitDustOrSpray() {}, addSkidMark() {} };
  const car = createVehicleController(new THREE.Scene(), world, particles);
  car.state.pos.set(0, 0.04, 0); car.state.heading = 0; car.state.vel.set(0, 0, 20);
  const events = [];
  car.update(1 / 60, { throttle: 0, brake: 0, steer: 0, handbrake: false }, true, null,
    (...event) => events.push(event));
  assert.ok(car.state.damage.front > 0 && car.state.health < 100);
  assert.ok(events.some(([type]) => type === 'collision'));
  car.repair();
  assert.equal(car.state.damage.front, 0);
  assert.equal(car.state.health, 100);
});
