import * as THREE from 'three';
import { ROAD_LAYOUT } from './world.js';

/**
 * Police AI System
 * - Spawns 1-3 cop cars based on wanted level
 * - Pursuit behaviour: chase, ram, roadblock
 * - Siren lights (red/blue alternating)
 * - Heat timer: escape zone clears wanted level
 */
export function createPoliceSystem(scene, world, particles, weapons) {
  const cops = [];
  let spawnCooldown = 0;

  const spawnOffsets = [
    { dx: 18, dz: 25 }, { dx: -18, dz: 25 }, { dx: 0, dz: -28 },
    { dx: 22, dz: -22 }, { dx: -22, dz: 18 },
  ];

  function spawnCop(playerPos) {
    if (cops.length >= 3) return;
    const off = spawnOffsets[cops.length % spawnOffsets.length];
    // Clamp spawn to world bounds
    const bounds = world.bounds || { minX: -60, maxX: 145, minZ: -140, maxZ: 140 };
    const sx = THREE.MathUtils.clamp(playerPos.x + off.dx, bounds.minX, bounds.maxX);
    const sz = THREE.MathUtils.clamp(playerPos.z + off.dz, bounds.minZ, bounds.maxZ);
    const cop = buildCopCar(scene);
    cop.pos.set(sx, 0, sz);
    cop.mesh.group.position.copy(cop.pos);
    cop.health = 100;
    cops.push(cop);
    // Register cop car as hittable for bullet raycasts
    weapons?.registerHittable(cop.mesh.group);
  }

  function update(dt, wantedLevel, playerPos, playerVehiclePos, playerInVehicle, onDamagePlayer) {
    spawnCooldown = Math.max(0, spawnCooldown - dt);
    const targetPos = playerInVehicle ? playerVehiclePos : playerPos;

    if (wantedLevel > 0 && cops.length < Math.min(wantedLevel, 3) && spawnCooldown <= 0) {
      spawnCop(targetPos);
      spawnCooldown = 8;
    }

    if (wantedLevel === 0 && cops.length > 0) {
      for (const c of cops) scene.remove(c.mesh.group);
      cops.length = 0;
    }

    for (let ci = cops.length - 1; ci >= 0; ci--) {
      const cop = cops[ci];

      // Remove destroyed cop
      if (cop.health <= 0) {
        particles?.emitSparks(cop.pos.x, cop.pos.y + 0.5, cop.pos.z, 20);
        scene.remove(cop.mesh.group);
        cops.splice(ci, 1);
        continue;
      }

      const dx = targetPos.x - cop.pos.x;
      const dz = targetPos.z - cop.pos.z;
      const dist = Math.hypot(dx, dz);

      const targetHeading = Math.atan2(dx, dz);
      let dh = targetHeading - cop.heading;
      while (dh >  Math.PI) dh -= Math.PI * 2;
      while (dh < -Math.PI) dh += Math.PI * 2;
      cop.heading += dh * Math.min(1, dt * (cop.speed > 4 ? 1.8 : 3.5));

      const maxSpd = 14 + wantedLevel * 2;
      const desired = dist > 6 ? maxSpd : 0;
      cop.speed = THREE.MathUtils.lerp(cop.speed, desired, Math.min(1, dt * 3.5));
      if (dist < 2.8) cop.speed *= 0.5;

      const bounds = world.bounds || { minX: -65, maxX: 150, minZ: -145, maxZ: 145 };
      cop.pos.x = THREE.MathUtils.clamp(cop.pos.x + Math.sin(cop.heading) * cop.speed * dt, bounds.minX, bounds.maxX);
      cop.pos.z = THREE.MathUtils.clamp(cop.pos.z + Math.cos(cop.heading) * cop.speed * dt, bounds.minZ, bounds.maxZ);
      cop.pos.y = world.getSurfaceAt(cop.pos.x, cop.pos.z, cop.pos.y).y;

      // Ram damage to player vehicle
      if (playerInVehicle && dist < 3.2) {
        const ramDmg = Math.round(cop.speed * 1.5);
        if (ramDmg > 2) onDamagePlayer?.(ramDmg);
        cop.speed *= 0.5;
      }
      // On-foot taser attack
      if (!playerInVehicle && dist < 2.8) {
        cop.attackTimer = (cop.attackTimer || 0) + dt;
        if (cop.attackTimer > 1.5) { cop.attackTimer = 0; onDamagePlayer?.(12); }
      } else { cop.attackTimer = 0; }

      cop.sirenTimer += dt;
      const sp = Math.floor(cop.sirenTimer * 5) % 2;
      cop.mesh.sirenL.material.emissive.setHex(sp === 0 ? 0xff2222 : 0x111111);
      cop.mesh.sirenR.material.emissive.setHex(sp === 1 ? 0x2244ff : 0x111111);
      cop.mesh.sirenL.material.emissiveIntensity = sp === 0 ? 3.5 : 0.1;
      cop.mesh.sirenR.material.emissiveIntensity = sp === 1 ? 3.5 : 0.1;

      cop.mesh.wheels.forEach((w) => { w.rotation.x += cop.speed * dt * 2.4; });
      cop.mesh.group.position.copy(cop.pos);
      cop.mesh.group.rotation.y = cop.heading;
      cop.mesh.brakeMat.emissiveIntensity = cop.speed < 1 ? 2.8 : 0.5;
    }
  }

  function getCopPositions() {
    return cops.map((c) => c.pos);
  }

  return { cops, update, getCopPositions };
}

function buildCopCar(scene) {
  const group = new THREE.Group();

  const bodyMat = new THREE.MeshPhysicalMaterial({
    color: 0xf0f0f0,
    roughness: 0.18,
    metalness: 0.65,
    clearcoat: 1.0,
    clearcoatRoughness: 0.06,
  });
  const darkMat = new THREE.MeshStandardMaterial({ color: 0x1a1f27, roughness: 0.5, metalness: 0.4 });
  const glassMat = new THREE.MeshPhysicalMaterial({ color: 0x0d1a28, roughness: 0.05, metalness: 0.3, transparent: true, opacity: 0.65, clearcoat: 1.0 });
  const tireMat = new THREE.MeshStandardMaterial({ color: 0x111419, roughness: 0.85 });
  const rimMat = new THREE.MeshStandardMaterial({ color: 0xd0d8e4, metalness: 0.9, roughness: 0.18 });
  const brakeMat = new THREE.MeshStandardMaterial({ color: 0xff3b47, emissive: 0xff2235, emissiveIntensity: 0.5 });

  // Body
  const body = new THREE.Mesh(new THREE.BoxGeometry(1.92, 0.68, 4.4), bodyMat);
  body.position.y = 0.6;
  body.castShadow = true;
  group.add(body);

  // Police stripe
  const stripe = new THREE.Mesh(new THREE.BoxGeometry(1.95, 0.22, 4.42), new THREE.MeshStandardMaterial({ color: 0x111111, roughness: 0.5 }));
  stripe.position.y = 0.6;
  group.add(stripe);

  // Blue/gold livery stripe
  const livery = new THREE.Mesh(new THREE.BoxGeometry(1.96, 0.1, 4.44), new THREE.MeshStandardMaterial({ color: 0x1a3fa0, roughness: 0.5, emissive: 0x1a3fa0, emissiveIntensity: 0.3 }));
  livery.position.y = 0.52;
  group.add(livery);

  // Cabin
  const cabin = new THREE.Mesh(new THREE.BoxGeometry(1.72, 0.58, 2.1), glassMat);
  cabin.position.set(0, 1.17, -0.1);
  cabin.castShadow = true;
  group.add(cabin);

  // Siren bar on roof
  const sirenBar = new THREE.Mesh(new THREE.BoxGeometry(1.4, 0.18, 0.55), darkMat);
  sirenBar.position.set(0, 1.56, -0.1);
  group.add(sirenBar);

  const sirenLMat = new THREE.MeshStandardMaterial({ color: 0xff2222, emissive: 0xff2222, emissiveIntensity: 3.5 });
  const sirenRMat = new THREE.MeshStandardMaterial({ color: 0x2244ff, emissive: 0x2244ff, emissiveIntensity: 3.5 });
  const sirenL = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.14, 0.42), sirenLMat);
  sirenL.position.set(-0.38, 1.66, -0.1);
  group.add(sirenL);
  const sirenR = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.14, 0.42), sirenRMat);
  sirenR.position.set(0.38, 1.66, -0.1);
  group.add(sirenR);

  // Front headlights
  [-0.72, 0.72].forEach((hx) => {
    const hl = new THREE.Mesh(new THREE.BoxGeometry(0.4, 0.1, 0.08), new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: 0xfff0d0, emissiveIntensity: 2.2 }));
    hl.position.set(hx, 0.68, 2.22);
    group.add(hl);
  });

  // Tail lights
  const tailBar = new THREE.Mesh(new THREE.BoxGeometry(1.72, 0.1, 0.08), brakeMat);
  tailBar.position.set(0, 0.72, -2.22);
  group.add(tailBar);

  // Ground shadow
  const shadow = new THREE.Mesh(new THREE.PlaneGeometry(2.4, 5.0), new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.28, depthWrite: false }));
  shadow.rotation.x = -Math.PI / 2;
  shadow.position.y = 0.02;
  group.add(shadow);

  // Wheels
  const wGeo = new THREE.CylinderGeometry(0.35, 0.35, 0.28, 16);
  wGeo.rotateZ(Math.PI / 2);
  const rGeo = new THREE.CylinderGeometry(0.21, 0.21, 0.3, 10);
  rGeo.rotateZ(Math.PI / 2);
  const wheels = [];
  [[-0.98, 1.4], [0.98, 1.4], [-0.98, -1.4], [0.98, -1.4]].forEach(([wx, wz]) => {
    const w = new THREE.Mesh(wGeo, tireMat);
    w.position.set(wx, 0.35, wz);
    w.add(new THREE.Mesh(rGeo, rimMat));
    group.add(w);
    wheels.push(w);
  });

  scene.add(group);

  return {
    mesh: { group, sirenL, sirenR, brakeMat, wheels },
    pos: new THREE.Vector3(0, 0, 0),
    heading: 0,
    speed: 0,
    sirenTimer: 0,
  };
}
