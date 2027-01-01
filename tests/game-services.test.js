import test from 'node:test';
import assert from 'node:assert/strict';
import { loadProfile, saveProfile, getRoadRoute } from '../src/game-services.js';
import { readGamepad } from '../src/game-input.js';
import { createMissionSystem } from '../src/engine/missions.js';
import { createCameraRig } from '../src/camera-rig.js';
import * as THREE from 'three';

test('profiles survive a round trip and reject invalid storage', () => {
  const data = new Map();
  const storage = { getItem: k => data.get(k), setItem: (k, v) => data.set(k, v) };
  const profile = { quality: 'low', route: false, rain: true, cash: 500, completed: ['race'] };
  assert.equal(saveProfile(storage, profile), true);
  assert.deepEqual(loadProfile(storage), profile);
  data.set('vice-lahore-profile', '{invalid');
  assert.equal(loadProfile(storage).quality, 'medium');
  assert.equal(saveProfile({ setItem() { throw Error('blocked'); } }, profile), false);
});

test('GPS follows connected roads and keeps endpoints', () => {
  const from = { x: 0, z: -40 }, to = { x: 112, z: 42 };
  const route = getRoadRoute(from, to);
  assert.deepEqual(route[0], from);
  assert.deepEqual(route.at(-1), to);
  for (let i = 1; i < route.length - 2; i++) {
    const a = route[i], b = route[i + 1];
    assert.ok(a.x === b.x || a.z === b.z);
  }
});

test('gamepad detects button edges and ignores stick drift', () => {
  const buttons = Array.from({ length: 16 }, (_, i) => ({ pressed: i === 3, value: i === 3 ? 1 : 0 }));
  const first = readGamepad({ axes: [0.05, -0.7, 0, 0], buttons });
  assert.equal(first.x, 0);
  assert.equal(first.y, 0.7);
  assert.equal(first.pressed(3), true);
  assert.equal(readGamepad({ axes: [], buttons }, first.down).pressed(3), false);
});

test('checkpoint missions complete and hide their marker', () => {
  const scene = new THREE.Scene();
  const missions = createMissionSystem(scene, { getSurfaceAt: () => ({ y: 0 }) });
  let reward = 0;
  missions.startMission('delivery');
  for (const p of missions.catalog[0].points) {
    missions.update(0.1, 0, p, 0, { onComplete: value => { reward = value; } });
  }
  assert.equal(reward, 1500);
  assert.equal(scene.children[0].visible, false);
});

test('camera stays finite in menu, on foot, driving and cinematic modes', () => {
  const camera = new THREE.PerspectiveCamera();
  const pos = new THREE.Vector3();
  const game = { started: false, mode: 'onfoot', cutscene: false, camYaw: 0, camPitch: 0.2,
    camCurrentPos: pos.clone(), camLookAt: pos.clone(), damageFlash: 0 };
  const character = { state: { pos, fovOffset: 0 } };
  const vehicle = { state: { pos, heading: 0, speed: 0, hitShake: 0 } };
  const update = createCameraRig(camera, game, character, vehicle);
  const frame = { dt: 0.016, elapsed: 1, activePlayerPos: pos, dragging: false,
    touchLook: null, padInput: { lookX: 0 }, recoil: 0 };
  for (const [started, mode, cutscene] of [[false, 'onfoot', false], [true, 'onfoot', false],
    [true, 'vehicle', false], [true, 'vehicle', true]]) {
    Object.assign(game, { started, mode, cutscene });
    update(frame);
    assert.ok(camera.position.toArray().every(Number.isFinite));
    assert.ok(Number.isFinite(camera.fov));
  }
});
