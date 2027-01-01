import * as THREE from 'three';

/**
 * Weapons System — 5 weapons with 3D models
 * VC-9MM  | COAST SMG | LAHORE SHOTGUN | SNIPER | ROCKET
 * - Raycast hit detection, muzzle flash, shell casings, recoil
 * - Scope zoom for sniper, rocket with trail particle
 * - 3D weapon mesh attached to camera / character hand
 */

const WEAPON_DEFS = {
  'FIST': {
    fireRate: 0.6, spread: 0, recoil: 0, muzzleLen: 0.8,
    auto: false, ranged: false, damage: 22,
    ammoType: 'melee', icon: '✊',
  },
  'VC-9MM': {
    fireRate: 0.18, spread: 0.025, recoil: 0.018, muzzleLen: 0.55,
    auto: false, ranged: true, damage: 18,
    ammoType: 'pistol', icon: '🔫',
  },
  'COAST SMG': {
    fireRate: 0.08, spread: 0.055, recoil: 0.012, muzzleLen: 0.52,
    auto: true, ranged: true, damage: 12,
    ammoType: 'smg', icon: '🔫',
  },
  'LAHORE SG': {
    fireRate: 0.72, spread: 0.14, recoil: 0.06, muzzleLen: 0.72,
    auto: false, ranged: true, damage: 45, pellets: 8,
    ammoType: 'shotgun', icon: '💥',
  },
  'GT SNIPER': {
    fireRate: 1.4, spread: 0.004, recoil: 0.09, muzzleLen: 1.0,
    auto: false, ranged: true, damage: 95, scopeZoom: 4.0,
    ammoType: 'sniper', icon: '🎯',
  },
  'RPG-7': {
    fireRate: 2.5, spread: 0.018, recoil: 0.12, muzzleLen: 1.1,
    auto: false, ranged: true, damage: 150, explosive: true, blastRadius: 5.5,
    ammoType: 'rocket', icon: '💣',
  },
};

export function createWeaponSystem(scene, particles, audio) {
  const raycaster = new THREE.Raycaster();
  const hitObjects = [];

  // Shell casings
  const shellPool = [];
  const MAX_SHELLS = 48;
  const shellGeo = new THREE.CylinderGeometry(0.012, 0.012, 0.05, 6);
  const shellMat = new THREE.MeshStandardMaterial({ color: 0xd4a848, metalness: 0.9, roughness: 0.2 });
  for (let i = 0; i < MAX_SHELLS; i++) {
    const m = new THREE.Mesh(shellGeo, shellMat);
    m.visible = false;
    scene.add(m);
    shellPool.push({ mesh: m, alive: false, pos: new THREE.Vector3(), vel: new THREE.Vector3(), life: 0, rotSpeed: new THREE.Vector3() });
  }
  let shellCursor = 0;

  // Muzzle flash
  const flashMat = new THREE.MeshBasicMaterial({
    color: 0xffee88, transparent: true, opacity: 0,
    depthWrite: false, blending: THREE.AdditiveBlending,
  });
  const flashMesh = new THREE.Mesh(new THREE.PlaneGeometry(0.5, 0.5), flashMat);
  flashMesh.renderOrder = 10;
  scene.add(flashMesh);
  let flashTimer = 0;

  // Bullet hole decals
  const MAX_DECALS = 80;
  const decalGeo = new THREE.PlaneGeometry(0.16, 0.16);
  const decalMat = new THREE.MeshBasicMaterial({
    color: 0x0a0a0a, transparent: true, opacity: 0.75,
    depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4,
  });
  const decalPool = [];
  let decalCursor = 0;
  for (let i = 0; i < MAX_DECALS; i++) {
    const d = new THREE.Mesh(decalGeo, decalMat.clone());
    d.visible = false;
    scene.add(d);
    decalPool.push(d);
  }

  // Active rockets
  const rockets = [];
  const rocketGeo = new THREE.CylinderGeometry(0.06, 0.06, 0.55, 8);
  rocketGeo.rotateX(Math.PI / 2);
  const rocketMat = new THREE.MeshStandardMaterial({ color: 0x444444, roughness: 0.5 });

  // 3D Weapon models (simple procedural)
  const weaponMeshes = {};
  function buildWeaponMesh(name) {
    const g = new THREE.Group();
    if (name === 'VC-9MM') {
      const body = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.12, 0.26), new THREE.MeshStandardMaterial({ color: 0x222222, roughness: 0.5, metalness: 0.6 }));
      body.position.set(0, 0, 0);
      const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.015, 0.015, 0.22, 8), new THREE.MeshStandardMaterial({ color: 0x111111, metalness: 0.9, roughness: 0.2 }));
      barrel.rotation.x = Math.PI / 2;
      barrel.position.set(0, 0.02, 0.22);
      const grip = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.14, 0.08), new THREE.MeshStandardMaterial({ color: 0x1a1a2e, roughness: 0.8 }));
      grip.position.set(0, -0.12, 0.05);
      grip.rotation.x = 0.2;
      g.add(body, barrel, grip);
    } else if (name === 'COAST SMG') {
      const body = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.10, 0.42), new THREE.MeshStandardMaterial({ color: 0x1a1a1a, roughness: 0.45, metalness: 0.7 }));
      const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.014, 0.014, 0.28, 8), new THREE.MeshStandardMaterial({ color: 0x0d0d0d, metalness: 0.95, roughness: 0.15 }));
      barrel.rotation.x = Math.PI / 2;
      barrel.position.set(0, 0.02, 0.35);
      const mag = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.18, 0.06), new THREE.MeshStandardMaterial({ color: 0x252525, roughness: 0.6 }));
      mag.position.set(0, -0.14, 0.02);
      const stock = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.06, 0.18), new THREE.MeshStandardMaterial({ color: 0x1a1a1a, roughness: 0.5 }));
      stock.position.set(0, 0.02, -0.28);
      g.add(body, barrel, mag, stock);
    } else if (name === 'LAHORE SG') {
      const body = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.11, 0.55), new THREE.MeshStandardMaterial({ color: 0x3a2a18, roughness: 0.8 }));
      const barrel1 = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.022, 0.5, 8), new THREE.MeshStandardMaterial({ color: 0x222222, metalness: 0.85 }));
      barrel1.rotation.x = Math.PI / 2;
      barrel1.position.set(-0.022, 0.02, 0.38);
      const barrel2 = barrel1.clone();
      barrel2.position.set(0.022, 0.02, 0.38);
      const stock = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.12, 0.26), new THREE.MeshStandardMaterial({ color: 0x5c3d1e, roughness: 0.9 }));
      stock.position.set(0, -0.02, -0.3);
      g.add(body, barrel1, barrel2, stock);
    } else if (name === 'GT SNIPER') {
      const body = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.09, 0.78), new THREE.MeshStandardMaterial({ color: 0x1a2230, roughness: 0.5, metalness: 0.6 }));
      const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.012, 0.6, 8), new THREE.MeshStandardMaterial({ color: 0x0d0d0d, metalness: 0.95 }));
      barrel.rotation.x = Math.PI / 2;
      barrel.position.set(0, 0.02, 0.6);
      const scope = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.025, 0.28, 12), new THREE.MeshStandardMaterial({ color: 0x111111, metalness: 0.9 }));
      scope.rotation.x = Math.PI / 2;
      scope.position.set(0, 0.06, 0.12);
      const stock = new THREE.Mesh(new THREE.BoxGeometry(0.055, 0.14, 0.24), new THREE.MeshStandardMaterial({ color: 0x3a2a18, roughness: 0.85 }));
      stock.position.set(0, -0.04, -0.4);
      g.add(body, barrel, scope, stock);
    } else if (name === 'RPG-7') {
      const tube = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.055, 1.0, 12), new THREE.MeshStandardMaterial({ color: 0x2d4a1e, roughness: 0.75 }));
      tube.rotation.x = Math.PI / 2;
      tube.position.set(0, 0, 0.1);
      const frontFlare = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.055, 0.12, 12), new THREE.MeshStandardMaterial({ color: 0x222222, metalness: 0.8 }));
      frontFlare.rotation.x = Math.PI / 2;
      frontFlare.position.set(0, 0, 0.66);
      const grip = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.16, 0.08), new THREE.MeshStandardMaterial({ color: 0x1a1a1a, roughness: 0.8 }));
      grip.position.set(0, -0.14, 0.12);
      g.add(tube, frontFlare, grip);
    }
    return g;
  }

  // Build all weapon models (hidden by default)
  Object.keys(WEAPON_DEFS).forEach((name) => {
    if (name === 'FIST') return;
    const m = buildWeaponMesh(name);
    m.visible = false;
    scene.add(m);
    weaponMeshes[name] = m;
  });

  const tmpDir = new THREE.Vector3();
  const tmpOrigin = new THREE.Vector3();
  let recoilKick = 0;
  let recoilYaw = 0;
  let lastShotTime = 0;
  let gunFiredThisFrame = false;
  let scopeActive = false;
  let currentWeaponName = 'VC-9MM';

  function registerHittable(obj) {
    hitObjects.push(obj);
  }

  function setActiveWeapon(name) {
    currentWeaponName = name;
    // Update visible weapon mesh
    Object.entries(weaponMeshes).forEach(([n, m]) => { m.visible = (n === name); });
  }

  function updateWeaponMeshPose(cameraPos, cameraYaw, cameraPitch, inVehicle) {
    const m = weaponMeshes[currentWeaponName];
    if (!m || inVehicle) { if (m) m.visible = false; return; }
    m.visible = currentWeaponName !== 'FIST';
    const rightX = Math.cos(cameraYaw);
    const rightZ = -Math.sin(cameraYaw);
    const fwdX = Math.sin(cameraYaw);
    const fwdZ = Math.cos(cameraYaw);
    // Position in bottom-right of view, in front of player
    const swayX = Math.sin(Date.now() * 0.0008) * 0.012;
    const swayY = Math.cos(Date.now() * 0.0013) * 0.008;
    m.position.set(
      cameraPos.x + rightX * 0.34 + fwdX * 0.55 + swayX,
      cameraPos.y - 0.18 + swayY - Math.sin(cameraPitch) * 0.12,
      cameraPos.z + rightZ * 0.34 + fwdZ * 0.55
    );
    m.rotation.set(cameraPitch, cameraYaw + Math.PI, 0, 'YXZ');
  }

  function toggleScope() {
    const def = WEAPON_DEFS[currentWeaponName];
    if (def?.scopeZoom) {
      scopeActive = !scopeActive;
      return scopeActive ? def.scopeZoom : 1.0;
    }
    return null;
  }

  function shoot(originPos, dirYaw, dirPitch, weaponName, mag, onHit) {
    const now = performance.now() / 1000;
    const spec = WEAPON_DEFS[weaponName] || WEAPON_DEFS['VC-9MM'];

    if (!spec.ranged) return false;
    if (now - lastShotTime < spec.fireRate) return false;
    if (mag <= 0) { audio.playDryClick?.(); return false; }

    lastShotTime = now;
    gunFiredThisFrame = true;

    const pellets = spec.pellets || 1;
    for (let p = 0; p < pellets; p++) {
      const bYaw   = dirYaw   + (Math.random() - 0.5) * spec.spread;
      const bPitch = (dirPitch || 0) + (Math.random() - 0.5) * spec.spread * 0.5;

      tmpDir.set(
        Math.sin(bYaw) * Math.cos(bPitch),
        Math.sin(bPitch),
        Math.cos(bYaw) * Math.cos(bPitch)
      );
      tmpOrigin.copy(originPos);
      tmpOrigin.y += 1.1;

      raycaster.set(tmpOrigin, tmpDir);
      raycaster.far = spec.ammoType === 'sniper' ? 180 : 85;

      const hits = raycaster.intersectObjects(hitObjects, true);
      if (hits.length > 0) {
        const hit = hits[0];
        onHit?.(hit.point, hit.object, hit.distance, spec.damage);
        spawnDecal(hit.point, hit.face?.normal || new THREE.Vector3(0, 1, 0));
        particles.emitSparks(hit.point.x, hit.point.y, hit.point.z, spec.ammoType === 'shotgun' ? 4 : 6);
      }

      // Rocket projectile
      if (spec.explosive) {
        spawnRocket(tmpOrigin.clone(), tmpDir.clone(), spec.blastRadius, spec.damage, onHit);
      }
    }

    // Muzzle flash
    const mfFwd = new THREE.Vector3(Math.sin(dirYaw), 0, Math.cos(dirYaw));
    flashMesh.position.set(
      originPos.x + mfFwd.x * spec.muzzleLen,
      originPos.y + 1.15,
      originPos.z + mfFwd.z * spec.muzzleLen
    );
    flashMesh.lookAt(originPos.x, originPos.y + 1.15, originPos.z);
    flashMat.opacity = 0.9 + Math.random() * 0.1;
    flashTimer = spec.ammoType === 'shotgun' ? 0.09 : 0.055;

    // Shell casing ejection (not for rocket/shotgun)
    if (spec.ammoType !== 'rocket') {
      const shell = shellPool[shellCursor % MAX_SHELLS];
      shellCursor++;
      shell.alive = true; shell.life = 0;
      shell.pos.set(
        originPos.x + Math.cos(dirYaw) * 0.3,
        originPos.y + 1.1,
        originPos.z - Math.sin(dirYaw) * 0.3
      );
      shell.vel.set(
        Math.cos(dirYaw) * 2.8 + (Math.random() - 0.5) * 1.5,
        3.5 + Math.random() * 1.5,
        -Math.sin(dirYaw) * 2.8 + (Math.random() - 0.5) * 1.5
      );
      shell.rotSpeed.set((Math.random() - 0.5) * 25, (Math.random() - 0.5) * 20, (Math.random() - 0.5) * 18);
      shell.mesh.visible = true;
    }

    recoilKick = Math.min(0.14, recoilKick + spec.recoil);
    recoilYaw += (Math.random() - 0.5) * spec.recoil * 0.4;

    audio.playGunshot?.(weaponName);
    return true;
  }

  function spawnDecal(pos, normal) {
    const d = decalPool[decalCursor % MAX_DECALS];
    decalCursor++;
    d.position.copy(pos).addScaledVector(normal, 0.02);
    d.lookAt(pos.clone().add(normal));
    d.rotation.z = Math.random() * Math.PI * 2;
    d.visible = true;
  }

  function spawnRocket(pos, dir, blastR, dmg, onHit) {
    const mesh = new THREE.Mesh(rocketGeo, rocketMat);
    mesh.position.copy(pos);
    scene.add(mesh);
    rockets.push({ mesh, pos: pos.clone(), dir: dir.normalize(), speed: 22, life: 4, blastR, dmg, onHit });
  }

  function update(dt) {
    gunFiredThisFrame = false;

    if (flashTimer > 0) {
      flashTimer -= dt;
      flashMat.opacity = Math.max(0, flashTimer / 0.055);
    }

    recoilKick = Math.max(0, recoilKick - dt * 0.4);
    recoilYaw *= Math.exp(-dt * 9);

    // Shell physics
    for (const s of shellPool) {
      if (!s.alive) continue;
      s.life += dt;
      if (s.life > 2.8) { s.alive = false; s.mesh.visible = false; continue; }
      s.vel.y -= 14 * dt;
      s.pos.addScaledVector(s.vel, dt);
      if (s.pos.y < 0.05) { s.pos.y = 0.05; s.vel.y *= -0.28; s.vel.x *= 0.5; s.vel.z *= 0.5; }
      s.mesh.position.copy(s.pos);
      s.mesh.rotation.x += s.rotSpeed.x * dt;
      s.mesh.rotation.z += s.rotSpeed.z * dt;
    }

    // Rocket physics
    for (let ri = rockets.length - 1; ri >= 0; ri--) {
      const r = rockets[ri];
      r.life -= dt;
      r.pos.addScaledVector(r.dir, r.speed * dt);
      r.mesh.position.copy(r.pos);
      r.mesh.lookAt(r.pos.clone().add(r.dir));

      // Smoke trail
      particles.emitDustOrSpray(r.pos.x, r.pos.y, r.pos.z, 'gravel', 0.5);

      // Check hit or expire
      const testRay = new THREE.Raycaster(r.pos.clone(), r.dir.clone(), 0, r.speed * dt * 1.5);
      const hits = testRay.intersectObjects(hitObjects, true);
      let exploded = r.life <= 0;
      if (hits.length > 0) { exploded = true; r.pos.copy(hits[0].point); }

      if (exploded) {
        // Blast — hurt all entities in radius
        particles.emitSparks(r.pos.x, r.pos.y, r.pos.z, 32);
        r.onHit?.(r.pos, null, 0, r.dmg, true /* isExplosion */, r.blastR);
        audio.playExplosion?.();
        scene.remove(r.mesh);
        rockets.splice(ri, 1);
      }
    }
  }

  return {
    shoot, update, registerHittable, setActiveWeapon,
    updateWeaponMeshPose, toggleScope,
    getRecoil: () => ({ kick: recoilKick, yaw: recoilYaw }),
    isScoped: () => scopeActive,
    getDefs: () => WEAPON_DEFS,
    wasGunFiredThisFrame: () => gunFiredThisFrame,
  };
}

export { WEAPON_DEFS };
