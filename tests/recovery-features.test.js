import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { createMissionSystem } from '../src/engine/missions.js';
import { createPickupSystem } from '../src/engine/pickups.js';
import { createRenderBudget } from '../src/render-budget.js';
import { vehicleModel, readVehicleModel, writeVehicleModel } from '../src/vehicle-models.js';
import { readGalleryProgress, visitGalleryPiece } from '../src/gallery-progress.js';
import { createVehicleController } from '../src/engine/vehicle.js';

const world = { waypoints: [], getSurfaceAt: () => ({ y: 0 }) };
test('missions restore progress and reject invalid saves', () => {
  const missions = createMissionSystem(new THREE.Scene(), world);
  missions.startMission('delivery');
  missions.update(1, 1, { x: 0, z: -84 }, 0);
  const save = missions.snapshot();
  assert.equal(save.step, 1);
  missions.cancel();
  assert.equal(missions.restore(save), true);
  assert.deepEqual(missions.snapshot(), save);
  assert.equal(missions.restore({ ...save, step: 99 }), false);
  assert.equal(missions.restore({ ...save, timeLeft: -1 }), false);
  assert.equal(missions.restore(null), false);
});

test('paid services require an explicit request', () => {
  const pickups = createPickupSystem(new THREE.Scene(), world);
  const pad = pickups.pads[0], pos = new THREE.Vector3(pad.x, pad.y, pad.z);
  let calls = 0;
  pickups.update(10, 10, pos, null, () => calls++);
  assert.equal(calls, 0);
  pickups.update(1, 11, pos, null, () => calls++, true);
  assert.equal(calls, 1);
  pickups.update(1, 12, pos, null, () => calls++);
  assert.equal(calls, 1);
});

test('vehicle selection and gallery visits persist safely', () => {
  const data = new Map(), storage = { getItem: k => data.get(k), setItem: (k, v) => data.set(k, v) };
  assert.equal(vehicleModel('unknown').id, 'gt');
  writeVehicleModel(storage, 'suv'); assert.equal(readVehicleModel(storage), 'suv');
  assert.ok(vehicleModel('suv').maxSpeed < vehicleModel('gt').maxSpeed);
  visitGalleryPiece(storage, 'prism'); visitGalleryPiece(storage, 'prism'); visitGalleryPiece(storage, 'invalid');
  assert.deepEqual(readGalleryProgress(storage), ['prism']);
});

test('render budget reduces resolution under sustained load and recovers', () => {
  const budget = createRenderBudget(); budget.reset(1.5);
  let ratio;
  for (let i = 0; i < 200; i++) ratio = budget.sample(0.05) ?? ratio;
  assert.ok(ratio < 1.5 && ratio >= 0.75);
  const low = ratio;
  for (let i = 0; i < 1200; i++) ratio = budget.sample(1 / 60) ?? ratio;
  assert.ok(ratio > low && ratio <= 1.5);
});

test('vehicle visuals switch and the GT remains available for preview', t => {
  const gradient = { addColorStop() {} };
  const context = { createRadialGradient: () => gradient, createLinearGradient: () => gradient,
    fillRect() {}, beginPath() {}, moveTo() {}, lineTo() {}, closePath() {}, fill() {} };
  const previousDocument = globalThis.document;
  globalThis.document = { createElement: () => ({ getContext: () => context }) };
  t.after(() => { globalThis.document = previousDocument; });
  const scene = new THREE.Scene();
  const controller = createVehicleController(scene, { ...world, bounds: { minX: -100, maxX: 100, minZ: -100, maxZ: 100 } }, {});
  for (const id of ['sedan', 'suv', 'van', 'gt']) {
    assert.equal(controller.setModel(id), id);
    assert.equal(controller.getModel(), id);
    assert.ok(controller.getGtPreview().children.length > 0);
  }
});
