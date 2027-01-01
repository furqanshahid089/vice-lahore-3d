import test from 'node:test';
import assert from 'node:assert/strict';
import { footprintContact, trafficPose } from '../src/engine/traffic-motion.js';
import { createRenderBudget } from '../src/render-budget.js';

test('oriented footprints separate parallel traffic and detect crossing vehicles', () => {
  const a = { x: 0, z: 0, heading: 0, halfLen: 2.3, halfW: 1 };
  assert.equal(footprintContact(a, { ...a, x: 2.5 }), null);
  assert.ok(footprintContact(a, { ...a, x: 1.5, heading: Math.PI / 2 }));
  assert.equal(footprintContact(a, { ...a, z: 5 }), null);
  assert.ok(footprintContact(a, { ...a, z: 5 }, 0.5));
});

test('traffic follows a continuous turn across a road junction', () => {
  const map = { nodes: [{ x: 0, z: -30 }, { x: 0, z: 0 }, { x: 30, z: 0 }], nodeHeights: [0, 0, 0] };
  const widths = new Map([['0,1', 8], ['1,2', 12]]);
  const before = trafficPose(map, { prev: -1, from: 0, to: 1, next: 2, distance: 30 }, widths);
  const after = trafficPose(map, { prev: 0, from: 1, to: 2, next: -1, distance: 0 }, widths);
  assert.ok(Math.hypot(before.x - after.x, before.z - after.z) < 1e-6);
  assert.ok(Math.abs(before.heading - after.heading) < 1e-6);
  const approach = trafficPose(map, { prev: -1, from: 0, to: 1, next: 2, distance: 20 }, widths);
  const exit = trafficPose(map, { prev: 0, from: 1, to: 2, next: -1, distance: 10 }, widths);
  assert.ok(approach.z < before.z && exit.x > after.x);
});

test('render budget adapts during sustained sub-four-FPS play', () => {
  const budget = createRenderBudget(); budget.reset(1.5);
  let ratio = null;
  for (let i = 0; i < 8; i++) ratio = budget.sample(0.4) ?? ratio;
  assert.ok(ratio < 1.5);
});
