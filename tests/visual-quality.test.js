import test from 'node:test';
import assert from 'node:assert/strict';
import { createCityRoadMaterial, createRoadSurfaceMaps, createPavingMaterial, createContactMaterial } from '../src/engine/visual-surfaces.js';
import { createPalmCrownGeometry } from '../src/engine/foliage.js';
import { cameraSegmentHit } from '../src/camera-rig.js';
import { loadProfile, QUALITY } from '../src/game-services.js';

test('road surfaces share maps and respond to wetness', () => {
  const surface = createCityRoadMaterial();
  assert.equal(surface.material.map, createRoadSurfaceMaps().map);
  surface.update(0.9);
  assert.ok(surface.material.normalScale.x < 0.4);
  assert.ok(surface.material.metalness > 0.15);
  const shader = { uniforms: {}, fragmentShader: '#include <common>\n#include <roughnessmap_fragment>' };
  surface.material.onBeforeCompile(shader);
  assert.equal(shader.uniforms.uRoadWetness.value, 0.9);
  assert.ok(shader.fragmentShader.includes('puddle'));
  assert.ok(createPavingMaterial().map && createContactMaterial().transparent);
});

test('palm geometry and camera obstruction calculations are finite', () => {
  const crown = createPalmCrownGeometry();
  assert.ok(crown.getAttribute('position').count > 100);
  assert.ok([...crown.getAttribute('normal').array].every(Number.isFinite));
  const box = { minX: -1, maxX: 1, minZ: 2, maxZ: 3, minY: 0, maxY: 4 };
  assert.equal(cameraSegmentHit({ x: 0, y: 1, z: 0 }, { x: 0, y: 1, z: 5 }, box), 0.4);
  assert.equal(cameraSegmentHit({ x: 4, y: 1, z: 0 }, { x: 4, y: 1, z: 5 }, box), null);
});

test('ultra quality is a valid saved preset', () => {
  const profile = loadProfile({ getItem: () => JSON.stringify({ quality: 'ultra' }) });
  assert.equal(profile.quality, 'ultra');
  assert.ok(QUALITY.ultra.detailDistance > QUALITY.high.detailDistance);
  assert.ok(QUALITY.ultra.shadowSize > QUALITY.high.shadowSize);
});
