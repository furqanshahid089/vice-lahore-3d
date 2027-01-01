import * as THREE from 'three';

/**
 * Pooled GPU-friendly Particle & Skid Mark System
 * Handles subtle tire dust, sand plumes, wet-road spray, drift smoke,
 * collision impulse sparks/debris, and rain streaks during puddle weather.
 */
export function createParticleSystem(scene) {
  const MAX_PARTICLES = 320;
  const positions = new Float32Array(MAX_PARTICLES * 3);
  const colors = new Float32Array(MAX_PARTICLES * 3);
  const sizes = new Float32Array(MAX_PARTICLES);

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  geo.setAttribute('size', new THREE.BufferAttribute(sizes, 1));

  const puffCanvas = document.createElement('canvas');
  puffCanvas.width = 64;
  puffCanvas.height = 64;
  const pCtx = puffCanvas.getContext('2d');
  const pGrad = pCtx.createRadialGradient(32, 32, 2, 32, 32, 30);
  pGrad.addColorStop(0, 'rgba(255,255,255,0.95)');
  pGrad.addColorStop(0.45, 'rgba(255,255,255,0.45)');
  pGrad.addColorStop(1, 'rgba(255,255,255,0)');
  pCtx.fillStyle = pGrad;
  pCtx.fillRect(0, 0, 64, 64);
  const puffTex = new THREE.CanvasTexture(puffCanvas);

  const mat = new THREE.PointsMaterial({
    size: 0.72,
    map: puffTex,
    vertexColors: true,
    transparent: true,
    opacity: 0.34,
    depthWrite: false,
    sizeAttenuation: true,
  });

  const points = new THREE.Points(geo, mat);
  points.frustumCulled = false;
  scene.add(points);

  const pool = [];
  for (let i = 0; i < MAX_PARTICLES; i++) {
    pool.push({
      alive: false,
      x: 0, y: -999, z: 0,
      vx: 0, vy: 0, vz: 0,
      life: 0, maxLife: 1,
      gravity: 0,
      r: 1, g: 1, b: 1,
    });
  }
  let cursor = 0;

  // Rain streaks for puddle weather mode
  const RAIN_COUNT = 220;
  const rainPos = new Float32Array(RAIN_COUNT * 6);
  const rainGeo = new THREE.BufferGeometry();
  rainGeo.setAttribute('position', new THREE.BufferAttribute(rainPos, 3));
  const rainMat = new THREE.LineBasicMaterial({
    color: 0xdbe8f0,
    transparent: true,
    opacity: 0.0,
    depthWrite: false,
  });
  const rainLines = new THREE.LineSegments(rainGeo, rainMat);
  rainLines.frustumCulled = false;
  scene.add(rainLines);

  const SPLASH_COUNT = 64;
  const splashGeometry = new THREE.RingGeometry(0.78, 1, 16).rotateX(-Math.PI / 2);
  const splashMaterial = new THREE.MeshBasicMaterial({ color: 0xb6cbd4, transparent: true,
    opacity: 0, depthWrite: false, side: THREE.DoubleSide });
  const splashes = new THREE.InstancedMesh(splashGeometry, splashMaterial, SPLASH_COUNT);
  splashes.frustumCulled = false; scene.add(splashes);
  const splashDummy = new THREE.Object3D();
  const splashSeeds = Array.from({ length: SPLASH_COUNT }, () => ({
    age: Math.random(), x: 0, y: -999, z: 0,
  }));

  const rainSeeds = [];
  for (let i = 0; i < RAIN_COUNT; i++) {
    rainSeeds.push({
      x: (Math.random() - 0.5) * 60,
      y: Math.random() * 26,
      z: (Math.random() - 0.5) * 60,
      spd: 24 + Math.random() * 14,
    });
  }

  // Persistent fading tire skid marks
  const MAX_SKIDS = 240;
  const skidGeo = new THREE.PlaneGeometry(0.32, 0.95);
  skidGeo.rotateX(-Math.PI / 2);
  const skidMat = new THREE.MeshBasicMaterial({
    color: 0x12151a,
    transparent: true,
    opacity: 0.42,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -2,
  });
  const skidInst = new THREE.InstancedMesh(skidGeo, skidMat, MAX_SKIDS);
  skidInst.frustumCulled = false;
  const dummy = new THREE.Object3D();
  dummy.position.set(0, -100, 0);
  dummy.updateMatrix();
  for (let i = 0; i < MAX_SKIDS; i++) skidInst.setMatrixAt(i, dummy.matrix);
  scene.add(skidInst);
  let skidCursor = 0;

  function emit(opts) {
    const count = opts.count ?? 1;
    for (let i = 0; i < count; i++) {
      const p = pool[cursor];
      cursor = (cursor + 1) % MAX_PARTICLES;
      p.alive = true;
      p.x = opts.x + (Math.random() - 0.5) * (opts.spread ?? 0.3);
      p.y = opts.y + Math.random() * (opts.spreadY ?? 0.15);
      p.z = opts.z + (Math.random() - 0.5) * (opts.spread ?? 0.3);
      p.vx = (opts.vx ?? 0) + (Math.random() - 0.5) * (opts.randV ?? 1.2);
      p.vy = (opts.vy ?? 0.8) + Math.random() * (opts.randVY ?? 0.9);
      p.vz = (opts.vz ?? 0) + (Math.random() - 0.5) * (opts.randV ?? 1.2);
      p.life = 0;
      p.maxLife = opts.life ?? 0.65;
      p.gravity = opts.gravity ?? 0.0;
      const c = opts.color ?? [0.92, 0.82, 0.68];
      p.r = c[0]; p.g = c[1]; p.b = c[2];
    }
  }

  function emitDustOrSpray(x, y, z, surfaceType, speedFactor = 1) {
    let color = [0.88, 0.78, 0.64]; // warm golden dust
    if (surfaceType === 'wet') color = [0.80, 0.90, 0.96];
    else if (surfaceType === 'sand') color = [0.94, 0.80, 0.60];
    else if (surfaceType === 'gravel') color = [0.68, 0.64, 0.58];
    emit({
      x, y: y + 0.12, z,
      count: surfaceType === 'wet' ? 2 : 1,
      spread: 0.35,
      vy: (0.6 + speedFactor * 1.1) * (surfaceType === 'wet' ? 1.4 : 0.85),
      randV: 1.4,
      life: surfaceType === 'wet' ? 0.38 : 0.65,
      gravity: surfaceType === 'wet' ? 4.5 : -0.35,
      color,
    });
  }

  function emitSparks(x, y, z, count = 14) {
    emit({
      x, y, z,
      count,
      spread: 0.25,
      spreadY: 0.25,
      vy: 3.4,
      randV: 6.5,
      randVY: 3.5,
      life: 0.42,
      gravity: 14.0,
      color: [1.0, 0.72, 0.38],
    });
  }

  function addSkidMark(x, y, z, yaw, scaleZ = 1) {
    dummy.position.set(x, y + 0.025, z);
    dummy.rotation.set(0, yaw, 0);
    dummy.scale.set(1, 1, scaleZ);
    dummy.updateMatrix();
    skidInst.setMatrixAt(skidCursor, dummy.matrix);
    skidInst.instanceMatrix.needsUpdate = true;
    skidCursor = (skidCursor + 1) % MAX_SKIDS;
  }

  function update(dt, focusPos, wetness, world) {
    for (let i = 0; i < MAX_PARTICLES; i++) {
      const p = pool[i];
      if (!p.alive) {
        positions[i * 3 + 1] = -999;
        continue;
      }
      p.life += dt;
      if (p.life >= p.maxLife) {
        p.alive = false;
        positions[i * 3 + 1] = -999;
        continue;
      }
      p.vy -= p.gravity * dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.z += p.vz * dt;
      const fade = 1 - p.life / p.maxLife;
      positions[i * 3] = p.x;
      positions[i * 3 + 1] = p.y;
      positions[i * 3 + 2] = p.z;
      colors[i * 3] = p.r * fade;
      colors[i * 3 + 1] = p.g * fade;
      colors[i * 3 + 2] = p.b * fade;
    }
    geo.attributes.position.needsUpdate = true;
    geo.attributes.color.needsUpdate = true;

    // Rain visibility only when approaching puddles mode
    const rainAlpha = THREE.MathUtils.smoothstep(wetness, 0.72, 0.96) * 0.34;
    rainMat.opacity = rainAlpha;
    rainLines.visible = rainAlpha > 0.01;
    splashMaterial.opacity = THREE.MathUtils.smoothstep(wetness, 0.77, 0.96) * 0.32;
    splashes.visible = splashMaterial.opacity > 0.01 && Boolean(focusPos);
    if (splashes.visible) {
      for (let i = 0; i < SPLASH_COUNT; i++) {
        const seed = splashSeeds[i];
        seed.age += dt * (1.3 + (i % 5) * 0.16);
        if (seed.y === -999 || seed.age >= 1 || Math.hypot(seed.x - focusPos.x, seed.z - focusPos.z) > 22) {
          seed.age %= 1;
          seed.x = focusPos.x + (Math.random() - 0.5) * 34;
          seed.z = focusPos.z + (Math.random() - 0.5) * 34;
          seed.y = (world?.getSurfaceAt(seed.x, seed.z, focusPos.y)?.y ?? focusPos.y) + 0.06;
        }
        const radius = (0.025 + seed.age * 0.19) * Math.min(1, (1 - seed.age) * 5);
        splashDummy.position.set(seed.x, seed.y, seed.z);
        splashDummy.scale.set(radius, 1, radius); splashDummy.updateMatrix();
        splashes.setMatrixAt(i, splashDummy.matrix);
      }
      splashes.instanceMatrix.needsUpdate = true;
    }
    if (rainAlpha > 0.01 && focusPos) {
      for (let i = 0; i < RAIN_COUNT; i++) {
        const s = rainSeeds[i];
        s.y -= s.spd * dt;
        if (s.y < -1) s.y = 24 + Math.random() * 5;
        const wx = focusPos.x + s.x;
        const wz = focusPos.z + s.z;
        const idx = i * 6;
        rainPos[idx] = wx;
        rainPos[idx + 1] = s.y;
        rainPos[idx + 2] = wz;
        rainPos[idx + 3] = wx - 0.14;
        rainPos[idx + 4] = s.y - 1.2;
        rainPos[idx + 5] = wz;
      }
      rainGeo.attributes.position.needsUpdate = true;
    }
  }

  return { emit, emitDustOrSpray, emitSparks, addSkidMark, update };
}
