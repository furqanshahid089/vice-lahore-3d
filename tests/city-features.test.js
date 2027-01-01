import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { normalizeGarage, readGarage, writeGarage } from '../src/garage-options.js';
import { readCheckpoint } from '../src/checkpoint.js';
import { applyAtmosphere, WEATHER } from '../src/atmosphere.js';
import { createDayNightCycle } from '../src/engine/daynight.js';

test('garage options validate and survive storage failures', () => {
  const data = new Map();
  const storage = { getItem: k => data.get(k), setItem: (k, v) => data.set(k, v) };
  assert.deepEqual(normalizeGarage(null), { paint: 'coral', rims: 'chrome', spoiler: true });
  assert.equal(writeGarage(storage, { paint: 'blue', rims: 'gold', spoiler: false }), true);
  assert.deepEqual(readGarage(storage), { paint: 'blue', rims: 'gold', spoiler: false });
  assert.equal(normalizeGarage({ paint: '__proto__', rims: 'invalid' }).paint, 'coral');
  const unavailable = { getItem() { throw Error(); }, setItem() { throw Error(); } };
  assert.equal(readGarage(unavailable).rims, 'chrome');
  assert.equal(writeGarage(unavailable, {}), false);
});

test('position saves reject other maps and out-of-bounds coordinates', () => {
  const bounds = { minX: -10, maxX: 10, minZ: -20, maxZ: 20 };
  const p = { x: 2, y: 99, z: 3, heading: 0.5 };
  const save = { mapMode: 'city', mode: 'vehicle', player: p, vehicle: p };
  assert.equal(readCheckpoint(save, 'city', bounds).vehicle.y, 8);
  assert.equal(readCheckpoint(save, 'gulberg', bounds), null);
  assert.equal(readCheckpoint({ ...save, player: { ...p, x: Infinity } }, 'city', bounds), null);
  assert.equal(readCheckpoint({ ...save, vehicle: { ...p, z: 21 } }, 'city', bounds), null);
  assert.equal(readCheckpoint({ ...save, mode: 'invalid' }, 'city', bounds), null);
});

test('weather changes fog gradually and night lighting follows the clock', () => {
  const scene = { fog: new THREE.FogExp2(0xffffff, 0.001) };
  applyAtmosphere(scene, {}, 'fog', 1);
  assert.ok(scene.fog.density > 0.001 && scene.fog.density < WEATHER.fog.fog);
  const cycle = createDayNightCycle();
  assert.equal(cycle.update(12).night, 0);
  assert.equal(cycle.update(2).night, 1);
  assert.ok(cycle.update(20).night > 0 && cycle.update(20).night < 1);
  assert.equal(cycle.update(2).streetLightsOn, true);
});
