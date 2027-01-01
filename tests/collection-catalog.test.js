import test from 'node:test';
import assert from 'node:assert/strict';
import { CAR_EDITIONS, VEHICLE_EXHIBITS, GALLERY_PIECES, PROJECT_ISSUES, findEdition } from '../src/collection-catalog.js';
import { normalizeGarage } from '../src/garage-options.js';

test('collection editions use valid garage options and have unique IDs', () => {
  assert.equal(new Set(CAR_EDITIONS.map(e => e.id)).size, CAR_EDITIONS.length);
  for (const edition of CAR_EDITIONS) {
    const options = normalizeGarage(edition);
    assert.equal(options.paint, edition.paint);
    assert.equal(options.rims, edition.rims);
    assert.equal(options.spoiler, edition.spoiler);
    assert.equal(findEdition(options)?.id, edition.id);
  }
  assert.equal(findEdition({ paint: 'blue', rims: 'gold', spoiler: false }), undefined);
});

test('showroom exhibits and issue sections have valid metadata', () => {
  assert.equal(new Set(VEHICLE_EXHIBITS.map(e => e.id)).size, VEHICLE_EXHIBITS.length);
  assert.equal(VEHICLE_EXHIBITS[0].id, 'gt');
  assert.ok(VEHICLE_EXHIBITS.slice(1).every(e => e.spec && /^#[0-9a-f]{6}$/i.test(e.color)));
  assert.ok(GALLERY_PIECES.length > 0);
  assert.ok(PROJECT_ISSUES.every(i => i.title && i.detail && i.area));
});
