import * as THREE from 'three';

/**
 * Weapons & Shooting System
 * - Raycast bullet hit detection vs traffic cars, pedestrians, buildings
 * - Muzzle flash particle burst
 * - Shell casing physics
 * - Recoil camera kick
 * - Weapon sway when aiming
 */
export function createWeaponSystem(scene, particles, audio) {
  const raycaster = new THREE.Raycaster();
  const hitObjects = []; // populated externally via registerHittable()

  const shellPool = [];
  const MAX_SHELLS = 40;
  const shellGeo = new THREE.CylinderGeometry(0.012, 0.012, 0.05, 6);
  const shellMat = new THREE.MeshStandardMaterial({ color: 0xd4a848, metalness: 0.9, roughness: 0.2 });
  for (let i = 0; i < MAX_SHELLS; i++) {
    const m = new THREE.Mesh(shellGeo, shellMat);
    m.visible = false;
    scene.add(m);
    shellPool.push({ mesh: m, alive: false, pos: new THREE.Vector3(), vel: new THREE.Vector3(), life: 0 });
  }
  let shellCursor = 0;

  // Muzzle flash plane
  const flashMat = new THREE.MeshBasicMaterial({
    color: 0xffdd88,
    transparent: true,
    opacity: 0,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });
  const flashMesh = new THREE.Mesh(new THREE.PlaneGeometry(0.45, 0.45), flashMat);
  flashMesh.renderOrder = 10;
  scene.add(flashMesh);
  let flashTimer = 0;

  const hitDecals = [];
  const MAX_DECALS = 60;
  const decalMat = new THREE.MeshBasicMaterial({ color: 0x1a1a1a, transparent: true, opacity: 0.72, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4 });
  let decalCursor = 0;

  const tmpDir = new THREE.Vector3();
  const tmpOrigin = new THREE.Vector3();

  let recoilKick = 0;
  let recoilYaw = 0;
  let lastShotTime = 0;
  let gunFiredThisFrame = false;

  const weapons = {
    'VC-9MM': { fireRate: 0.18, spread: 0.025, recoil: 0.018, muzzleLen: 0.55, auto: false },
    'COAST SMG': { fireRate: 0.08, spread: 0.055, recoil: 0.010, muzzleLen: 0.52, auto: true },
  };

  function registerHittable(obj) {
    hitObjects.push(obj);
  }

  function shoot(originPos, dirYaw, dirPitch, weaponName, mag, onHit) {
    const now = performance.now() / 1000;
    const spec = weapons[weaponName] || weapons['VC-9MM'];
    if (now - lastShotTime < spec.fireRate) return false;
    if (mag <= 0) {
      // Dry click
      audio.playDryClick?.();
      return false;
    }
    lastShotTime = now;
    gunFiredThisFrame = true;

    // Bullet direction with spread
    const spread = spec.spread;
    const bYaw = dirYaw + (Math.random() - 0.5) * spread;
    const bPitch = (dirPitch || 0) + (Math.random() - 0.5) * spread * 0.5;

    tmpDir.set(
      Math.sin(bYaw) * Math.cos(bPitch),
      Math.sin(bPitch),
      Math.cos(bYaw) * Math.cos(bPitch)
    );

    tmpOrigin.copy(originPos);
    tmpOrigin.y += 1.1; // eye height

    raycaster.set(tmpOrigin, tmpDir);
    raycaster.far = 85;

    const hits = raycaster.intersectObjects(hitObjects, true);
    if (hits.length > 0) {
      const hit = hits[0];
      onHit?.(hit.point, hit.object, hit.distance);

      // Bullet hole decal
      spawnDecal(hit.point, hit.face?.normal || new THREE.Vector3(0, 1, 0));

      // Impact sparks/dust
      particles.emitSparks(hit.point.x, hit.point.y, hit.point.z, 6);
    }

    // Muzzle flash
    flashMesh.position.set(
      originPos.x + Math.sin(bYaw) * spec.muzzleLen,
      originPos.y + 1.15,
      originPos.z + Math.cos(bYaw) * spec.muzzleLen
    );
    flashMesh.lookAt(originPos.x, originPos.y + 1.15, originPos.z);
    flashMat.opacity = 0.9 + Math.random() * 0.1;
    flashTimer = 0.055;

    // Shell casing ejection
    const shell = shellPool[shellCursor % MAX_SHELLS];
    shellCursor++;
    shell.alive = true;
    shell.life = 0;
    shell.pos.copy(originPos);
    shell.pos.y += 1.1;
    shell.pos.x += Math.cos(bYaw) * 0.3;
    shell.pos.z -= Math.sin(bYaw) * 0.3;
    shell.vel.set(
      Math.cos(bYaw) * 2.8 + (Math.random() - 0.5) * 1.5,
      3.5 + Math.random() * 1.5,
      -Math.sin(bYaw) * 2.8 + (Math.random() - 0.5) * 1.5
    );
    shell.mesh.visible = true;

    // Recoil
    recoilKick = Math.min(0.12, recoilKick + spec.recoil);
    recoilYaw += (Math.random() - 0.5) * spec.recoil * 0.4;

    audio.playGunshot?.(weaponName);

    return true;
  }

  function spawnDecal(pos, normal) {
    if (hitDecals.length < MAX_DECALS) {
      const d = new THREE.Mesh(new THREE.PlaneGeometry(0.18, 0.18), decalMat.clone());
      d.position.copy(pos).addScaledVector(normal, 0.02);
      d.lookAt(pos.clone().add(normal));
      scene.add(d);
      hitDecals.push(d);
    } else {
      // Recycle oldest
      const old = hitDecals[decalCursor % MAX_DECALS];
      old.position.copy(pos).addScaledVector(normal, 0.02);
      old.lookAt(pos.clone().add(normal));
      decalCursor++;
    }
  }

  function update(dt) {
    gunFiredThisFrame = false;

    // Muzzle flash fade
    if (flashTimer > 0) {
      flashTimer -= dt;
      flashMat.opacity = Math.max(0, flashTimer / 0.055);
    }

    // Recoil decay
    recoilKick = Math.max(0, recoilKick - dt * 0.35);
    recoilYaw *= Math.exp(-dt * 8);

    // Shell physics
    for (const s of shellPool) {
      if (!s.alive) continue;
      s.life += dt;
      if (s.life > 2.5) { s.alive = false; s.mesh.visible = false; continue; }
      s.vel.y -= 14 * dt;
      s.pos.x += s.vel.x * dt;
      s.pos.y += s.vel.y * dt;
      s.pos.z += s.vel.z * dt;
      if (s.pos.y < 0.05) {
        s.pos.y = 0.05;
        s.vel.y *= -0.32;
        s.vel.x *= 0.55;
        s.vel.z *= 0.55;
      }
      s.mesh.position.copy(s.pos);
      s.mesh.rotation.x += dt * 18;
      s.mesh.rotation.z += dt * 12;
    }
  }

  return {
    shoot,
    update,
    registerHittable,
    getRecoil: () => ({ kick: recoilKick, yaw: recoilYaw }),
    wasGunFiredThisFrame: () => gunFiredThisFrame,
  };
}
