import test from 'node:test';
import assert from 'node:assert/strict';
import { landscapeClearance, createCityLandscape } from '../src/engine/city-landscape.js';
import { vehicleSmokeEmission } from '../src/engine/vehicle-smoke.js';

const road = { a: { x: 0, z: 0 }, b: { x: 0, z: 256 }, width: 8 };
const building = { minX: 40, maxX: 60, minZ: 40, maxZ: 60 };

test('landscape respects road pavement and building footprints', () => {
  assert.equal(landscapeClearance(0, 30, [road], []), -6);
  assert.equal(landscapeClearance(50, 50, [], [building]), 0);
  const tile = createCityLandscape()(0, 0, 256, [road], [building]);
  assert.ok(tile.colliders.length > 0);
  for (const b of tile.colliders) {
    const x = (b.minX + b.maxX) / 2, z = (b.minZ + b.maxZ) / 2;
    assert.ok(landscapeClearance(x, z, [road], [building]) >= 2);
  }
});

test('smoke starts at the rear or bonnet and follows vehicle heading', () => {
  const p = { x: 10, y: 1, z: 20 }, v = { x: 8, z: 0 };
  const rear = vehicleSmokeEmission(p, Math.PI / 2, v, true, 4.7, 0.45);
  const front = vehicleSmokeEmission(p, Math.PI / 2, v, false, 4.7);
  assert.ok(rear.x < p.x && rear.y < front.y && front.x > p.x);
  assert.ok(Math.abs(rear.z - (p.z - 0.45)) < 1e-8);
  assert.ok(rear.vx < v.x && rear.vy < 0.3);
});
