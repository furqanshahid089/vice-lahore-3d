import * as THREE from 'three';
import { WORLD_BOUNDS } from './world.js';

/**
 * Pedestrian System — 20 walking NPCs on sidewalks
 * - Scatter/flee when player car is near
 * - React to gunshots (run away)
 * - Urdu/Punjabi flavour colour palettes
 */
export function createPedestrianSystem(scene, world) {
  const peds = [];
  const spawnPoints = [
    // West promenade
    { x: -22, z: -60 }, { x: -22, z: -30 }, { x: -22, z: 10 }, { x: -22, z: 40 }, { x: -22, z: 70 },
    // East sidewalk
    { x: 21, z: -50 }, { x: 21, z: -20 }, { x: 21, z: 15 }, { x: 21, z: 45 }, { x: 21, z: 80 },
    // Around Liberty Chowk
    { x: -8, z: -90 }, { x: 8, z: -90 }, { x: -5, z: -78 }, { x: 5, z: -78 },
    // Near Stadium
    { x: -35, z: 50 }, { x: -30, z: 35 }, { x: -50, z: 48 }, { x: -40, z: 60 },
    // Mid boulevard
    { x: 19, z: -60 }, { x: -21, z: 60 },
  ];

  const skinTones = [0xdca580, 0xc68642, 0xe8b89a, 0xa0714f, 0xf1c27d];
  const shirtColors = [0xff6f61, 0x2ec4b6, 0x4ea8de, 0xffb703, 0x9b5de5, 0x06d6a0, 0xff9f1c, 0xef476f, 0xffffff, 0x222222];
  const pantsColors = [0x283240, 0x4a3728, 0x1a2238, 0x2d3f2f, 0x3c2a1e, 0x1c1c2e];

  spawnPoints.forEach((sp, i) => {
    const ped = buildPedMesh(skinTones[i % skinTones.length], shirtColors[i % shirtColors.length], pantsColors[i % pantsColors.length]);
    scene.add(ped.root);

    peds.push({
      mesh: ped,
      pos: new THREE.Vector3(sp.x, 0, sp.z),
      heading: Math.random() * Math.PI * 2,
      speed: 0.9 + Math.random() * 0.6,
      state: 'walk', // 'walk' | 'flee' | 'idle' | 'panic'
      idleTimer: Math.random() * 3,
      animPhase: Math.random() * Math.PI * 2,
      waypointZ: sp.z,  // patrol along Z axis on sidewalk
      waypointDir: Math.random() > 0.5 ? 1 : -1,
      fleeTarget: new THREE.Vector3(),
      panicTimer: 0,
    });
  });

  function update(dt, playerPos, vehiclePos, inVehicle, gunFired) {
    for (const ped of peds) {
      const activeThreat = inVehicle ? vehiclePos : playerPos;

      const dxCar = activeThreat.x - ped.pos.x;
      const dzCar = activeThreat.z - ped.pos.z;
      const distThreat = Math.hypot(dxCar, dzCar);

      // Gunshot panic — all peds within 30m scatter
      if (gunFired) {
        const dxGun = playerPos.x - ped.pos.x;
        const dzGun = playerPos.z - ped.pos.z;
        if (Math.hypot(dxGun, dzGun) < 30) {
          ped.state = 'panic';
          ped.panicTimer = 4.0 + Math.random() * 3;
          ped.heading = Math.atan2(-dxGun, -dzGun) + (Math.random() - 0.5) * 1.2;
        }
      }

      // Vehicle threat — flee
      if (distThreat < 9 && inVehicle) {
        ped.state = 'flee';
        ped.heading = Math.atan2(-dxCar, -dzCar) + (Math.random() - 0.5) * 0.6;
        ped.panicTimer = 3.0;
      } else if (distThreat < 5 && !inVehicle) {
        ped.state = 'flee';
        ped.heading = Math.atan2(-dxCar, -dzCar);
        ped.panicTimer = 2.0;
      }

      if (ped.state === 'panic') {
        ped.panicTimer -= dt;
        if (ped.panicTimer <= 0) ped.state = 'walk';
      } else if (ped.state === 'flee') {
        ped.panicTimer -= dt;
        if (ped.panicTimer <= 0 && distThreat > 12) ped.state = 'walk';
      }

      const isFleeing = ped.state === 'flee' || ped.state === 'panic';
      const spd = isFleeing ? 4.8 : ped.speed;

      if (ped.state === 'idle') {
        ped.idleTimer -= dt;
        if (ped.idleTimer <= 0) {
          ped.state = 'walk';
          ped.idleTimer = 2 + Math.random() * 4;
          ped.waypointDir *= -1;
        }
      } else {
        // Walk patrol along sidewalk Z, bounce at limits
        ped.pos.x += Math.sin(ped.heading) * spd * dt;
        ped.pos.z += Math.cos(ped.heading) * spd * dt;

        // Clamp to world
        ped.pos.x = THREE.MathUtils.clamp(ped.pos.x, WORLD_BOUNDS.minX, WORLD_BOUNDS.maxX);
        ped.pos.z = THREE.MathUtils.clamp(ped.pos.z, WORLD_BOUNDS.minZ, WORLD_BOUNDS.maxZ);

        if (!isFleeing) {
          // Simple Z patrol — turn around at ±40 from spawn Z
          const dz = ped.pos.z - ped.waypointZ;
          if (Math.abs(dz) > 36) {
            ped.waypointDir *= -1;
            ped.idleTimer = 1 + Math.random() * 2;
            ped.state = 'idle';
          }
          // Gradually steer toward patrol heading
          const targetH = ped.waypointDir > 0 ? Math.PI : 0;
          let dh = targetH - ped.heading;
          while (dh > Math.PI) dh -= Math.PI * 2;
          while (dh < -Math.PI) dh += Math.PI * 2;
          ped.heading += dh * Math.min(1, dt * 2.5);
        }
      }

      // Snap to ground
      const surf = world.getSurfaceAt(ped.pos.x, ped.pos.z, ped.pos.y);
      ped.pos.y = surf.y;

      // Animation
      ped.animPhase += dt * (isFleeing ? 14 : 7) * (ped.state === 'idle' ? 0.1 : 1);
      const swing = Math.sin(ped.animPhase) * (isFleeing ? 0.9 : 0.55);
      const bob = Math.abs(Math.cos(ped.animPhase)) * (isFleeing ? 0.08 : 0.04);
      ped.mesh.leftLeg.rotation.x = swing;
      ped.mesh.rightLeg.rotation.x = -swing;
      ped.mesh.leftArm.rotation.x = -swing * 0.8;
      ped.mesh.rightArm.rotation.x = swing * 0.8;
      ped.mesh.body.position.y = bob;

      ped.mesh.root.position.copy(ped.pos);
      ped.mesh.root.rotation.y = ped.heading;
    }
  }

  return { peds, update };
}

function buildPedMesh(skinHex, shirtHex, pantsHex) {
  const root = new THREE.Group();
  const body = new THREE.Group();
  root.add(body);

  const skin = new THREE.MeshStandardMaterial({ color: skinHex, roughness: 0.65 });
  const shirt = new THREE.MeshStandardMaterial({ color: shirtHex, roughness: 0.6 });
  const pants = new THREE.MeshStandardMaterial({ color: pantsHex, roughness: 0.72 });
  const shoe = new THREE.MeshStandardMaterial({ color: 0x1a1a1a, roughness: 0.8 });

  // Torso
  const torso = new THREE.Mesh(new THREE.BoxGeometry(0.38, 0.48, 0.22), shirt);
  torso.position.y = 0.98;
  torso.castShadow = true;
  body.add(torso);

  // Head
  const head = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.24, 0.22), skin);
  head.position.y = 1.44;
  head.castShadow = true;
  body.add(head);

  // Arms
  [-0.26, 0.26].forEach((sx, si) => {
    const arm = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.42, 0.11), shirt);
    arm.position.set(sx, 0.9, 0);
    arm.castShadow = true;
    body.add(arm);
    if (si === 0) root._leftArm = arm;
    else root._rightArm = arm;
  });

  // Make arms as groups for rotation pivot
  const leftArm = new THREE.Group();
  leftArm.position.set(-0.26, 1.08, 0);
  const leftArmMesh = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.42, 0.11), shirt);
  leftArmMesh.position.y = -0.21;
  leftArmMesh.castShadow = true;
  leftArm.add(leftArmMesh);
  body.add(leftArm);

  const rightArm = new THREE.Group();
  rightArm.position.set(0.26, 1.08, 0);
  const rightArmMesh = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.42, 0.11), shirt);
  rightArmMesh.position.y = -0.21;
  rightArmMesh.castShadow = true;
  rightArm.add(rightArmMesh);
  body.add(rightArm);

  // Legs
  const leftLeg = new THREE.Group();
  leftLeg.position.set(-0.1, 0.72, 0);
  const leftLegMesh = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.62, 0.14), pants);
  leftLegMesh.position.y = -0.31;
  leftLegMesh.castShadow = true;
  leftLeg.add(leftLegMesh);
  const leftShoe = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.1, 0.22), shoe);
  leftShoe.position.set(0, -0.65, 0.04);
  leftLeg.add(leftShoe);
  body.add(leftLeg);

  const rightLeg = new THREE.Group();
  rightLeg.position.set(0.1, 0.72, 0);
  const rightLegMesh = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.62, 0.14), pants);
  rightLegMesh.position.y = -0.31;
  rightLegMesh.castShadow = true;
  rightLeg.add(rightLegMesh);
  const rightShoe = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.1, 0.22), shoe);
  rightShoe.position.set(0, -0.65, 0.04);
  rightLeg.add(rightShoe);
  body.add(rightLeg);

  return { root, body, leftArm, rightArm, leftLeg, rightLeg };
}
