import test from 'node:test';
import assert from 'node:assert/strict';
import { vehicleModel, longitudinalAcceleration } from '../src/vehicle-models.js';
import { vehicleBoxContact } from '../src/engine/vehicle-collision.js';

test('each vehicle accelerates toward its own top speed', () => {
  const speeds = [];
  for (const id of ['gt', 'sedan', 'suv', 'van']) {
    const model = vehicleModel(id);
    let speed = 0;
    for (let t = 0; t < 12000; t++) {
      speed = Math.min(model.maxSpeed, Math.max(0, speed +
        longitudinalAcceleration(model, speed, 1, 0, 0.24, 1) * 0.01));
    }
    assert.ok(speed > model.maxSpeed * 0.99);
    assert.ok(Math.abs(longitudinalAcceleration(model, model.maxSpeed, 1, 0, 0.24, 1)) < 1e-8);
    assert.ok(longitudinalAcceleration(model, 20, 0, 0, 0.24, 1) < 0);
    assert.ok(longitudinalAcceleration(model, 20, 0, 1, 0.24, 1) < -8);
    speeds.push(model.maxSpeed);
  }
  assert.ok(speeds.every((speed, i) => i === 0 || speed < speeds[i - 1]));
});

test('oriented vehicle footprint contacts walls at its nose and rotates with heading', () => {
  const wall = { minX: -1, maxX: 1, minZ: 2, maxZ: 3 };
  const contact = vehicleBoxContact(0, 0, 0, 1, 2.3, wall);
  assert.ok(contact && contact.nz < 0 && contact.depth > 0);
  assert.equal(vehicleBoxContact(0, 0, Math.PI / 2, 1, 2.3, wall), null);
});
