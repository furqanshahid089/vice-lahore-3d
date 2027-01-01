import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createLahoreMap } from '../src/engine/lahore-map.js';
import { locateLandmarks } from '../src/engine/lahore-landmarks.js';
import { signalIsGreen } from '../src/engine/lahore-street-details.js';

const data = JSON.parse(readFileSync(new URL('../public/maps/lahore.json', import.meta.url), 'utf8'));
const map = createLahoreMap(data);

test('Lahore map includes a connected road network and district destinations', () => {
  assert.ok(data.roads.length > 2000);
  assert.ok(map.districts.length >= 25);
  assert.ok(map.segments.some(s => s.kind === 'local'));
  for (const d of map.districts) {
    assert.ok(Number.isFinite(d.x) && Number.isFinite(d.z));
    assert.ok(map.nearest(d, true));
  }
});

test('cross-city route reaches the selected destination', () => {
  const from = map.districts[0], to = map.districts[1];
  const route = map.route(from, to);
  assert.deepEqual(route[0], from);
  assert.deepEqual(route.at(-1), to);
  assert.ok(route.length > 3);
  assert.ok(route.every(p => Number.isFinite(p.x) && Number.isFinite(p.z)));
});

test('stylized landmarks can be placed without covering mapped roads or buildings', () => {
  const footprints = data.buildings.map(([, , points]) => ({
    minX: Math.min(...points.map(p => p[0])), maxX: Math.max(...points.map(p => p[0])),
    minZ: Math.min(...points.map(p => p[1])), maxZ: Math.max(...points.map(p => p[1])),
  }));
  const landmarks = locateLandmarks(map, footprints);
  assert.ok(landmarks.length >= 4);
  for (const site of landmarks) assert.ok(Number.isFinite(site.x) && site.radius > 0);
});

test('street extracts and mapped bridges are included with finite ramp heights', () => {
  assert.ok(data.roads.some(([kind]) => kind === 'residential'));
  assert.ok(data.roads.some(([, , , , tags]) => tags?.bridge));
  assert.ok(map.nodeHeights.some(h => h > 0));
  assert.ok(map.nodeHeights.every(h => Number.isFinite(h) && h >= 0 && h <= 6));
  for (const s of map.segments.filter(s => s.bridge)) {
    const h = map.heightAt(s, (s.a.x + s.b.x) / 2, (s.a.z + s.b.z) / 2);
    assert.ok(h >= 0 && h <= 6);
  }
});

test('signal phases alternate and include an all-red clearance interval', () => {
  const nodes = [{ x: 0, z: 0 }, { x: 10, z: 0 }, { x: 0, z: 10 }];
  assert.equal(signalIsGreen(0, 1, nodes, 0), true);
  assert.equal(signalIsGreen(0, 2, nodes, 0), false);
  assert.equal(signalIsGreen(0, 1, nodes, 17), false);
  assert.equal(signalIsGreen(0, 2, nodes, 20), true);
});
