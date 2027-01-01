import * as THREE from 'three';
import { WORLD_BOUNDS } from './world.js';

/**
 * State-Machine Third-Person Character Controller
 * States: IDLE, JOG, SPRINT, STRAFE, JUMP, FALL, VAULT, ROLL_RECOVERY
 * - Smooth acceleration curves & momentum-based turning lean
 * - Slope/curb/stair Foot-IK ground adaptation (dual left/right probes)
 * - Sprint stamina drain/regen & dynamic FOV kick value
 * - Vault/mantle detection on low Art Deco walls & planters
 * - Roll recovery animation after high drops
 */
export function createCharacterController(scene, world, particles) {
  const bounds = world.bounds || WORLD_BOUNDS;
  const rig = buildCharacterRig();
  scene.add(rig.root);

  const state = {
    mesh: rig.root,
    pos: new THREE.Vector3(3.8, 0.02, 14.2), // Right next to the GT driver's door on wide Main Blvd Gulberg!
    vel: new THREE.Vector3(),
    heading: Math.PI, // facing North (-Z) toward the sunset palms & gantry
    yawRate: 0,
    speed: 0,
    fsm: 'IDLE',
    grounded: true,
    verticalVel: 0,
    fallPeakVel: 0,
    stamina: 100,
    sprinting: false,
    fovOffset: 0,
    leanRoll: 0,
    animPhase: 0,
    stepTimer: 0,
    surfaceType: 'concrete',
    // Vault state
    vaultTarget: null,
    vaultProgress: 0,
    vaultStart: new THREE.Vector3(),
    vaultEnd: new THREE.Vector3(),
    vaultPeakY: 1.5,
    canVault: false,
    // Roll recovery & melee
    rollTimer: 0,
    meleeTimer: 0,
  };

  rig.root.position.copy(state.pos);
  rig.root.rotation.y = state.heading;

  function findVaultableAhead() {
    const fwdX = Math.sin(state.heading);
    const fwdZ = Math.cos(state.heading);
    for (const v of world.vaultables) {
      const dx = v.x - state.pos.x;
      const dz = v.z - state.pos.z;
      const clampedX = THREE.MathUtils.clamp(state.pos.x, v.x - v.halfX, v.x + v.halfX);
      const clampedZ = THREE.MathUtils.clamp(state.pos.z, v.z - v.halfZ, v.z + v.halfZ);
      const dist = Math.hypot(state.pos.x - clampedX, state.pos.z - clampedZ);
      if (dist < 1.35) {
        const dot = (dx * fwdX + dz * fwdZ) / Math.max(0.01, Math.hypot(dx, dz));
        if (dot > 0.25) {
          return { v, clampedX, clampedZ };
        }
      }
    }
    return null;
  }

  function startVault(hit, onEvent) {
    const { v } = hit;
    const fwdX = Math.sin(state.heading);
    const fwdZ = Math.cos(state.heading);
    state.fsm = 'VAULT';
    state.vaultProgress = 0;
    state.vaultStart.copy(state.pos);
    state.vaultPeakY = v.topY + 0.35;
    // Land cleanly on the far side of the low wall/planter
    const pushDist = Math.max(v.halfX, v.halfZ) > 1.8
      ? (Math.abs(fwdX) > Math.abs(fwdZ) ? v.halfX * 2 + 1.1 : v.halfZ * 2 + 1.1)
      : Math.max(v.halfX, v.halfZ) * 2 + 1.05;
    const endX = state.pos.x + fwdX * pushDist;
    const endZ = state.pos.z + fwdZ * pushDist;
    const endY = world.getSurfaceAt(endX, endZ).y;
    state.vaultEnd.set(endX, endY, endZ);
    state.stamina = Math.max(0, state.stamina - 14);
    onEvent?.('vault', 150);
  }

  function update(dt, input, cameraYaw, active, onEvent, traffic) {
    if (!active) {
      rig.root.visible = false;
      return;
    }
    rig.root.visible = true;

    // Punch / Kick melee on G key
    if (input.meleePressed && state.grounded && state.fsm !== 'VAULT' && state.meleeTimer <= 0) {
      state.meleeTimer = 0.36;
      state.fsm = 'MELEE';
      onEvent?.('melee', { x: state.pos.x + Math.sin(state.heading) * 1.2, y: state.pos.y + 1, z: state.pos.z + Math.cos(state.heading) * 1.2 });
    }
    if (state.meleeTimer > 0) {
      state.meleeTimer -= dt;
      const p = Math.sin((1 - state.meleeTimer / 0.36) * Math.PI);
      rig.rightArm.rotation.x = -1.6 * p;
      rig.leftArm.rotation.x = 0.4 * p;
      rig.torso.rotation.y = -0.45 * p;
      if (state.meleeTimer <= 0) {
        rig.torso.rotation.y = 0;
        state.fsm = 'IDLE';
      }
    }

    // Handle active vault arc
    if (state.fsm === 'VAULT') {
      state.vaultProgress += dt * 2.1;
      const t = THREE.MathUtils.clamp(state.vaultProgress, 0, 1);
      state.pos.x = THREE.MathUtils.lerp(state.vaultStart.x, state.vaultEnd.x, t);
      state.pos.z = THREE.MathUtils.lerp(state.vaultStart.z, state.vaultEnd.z, t);
      const baseLine = THREE.MathUtils.lerp(state.vaultStart.y, state.vaultEnd.y, t);
      const arc = Math.sin(t * Math.PI) * (state.vaultPeakY - Math.min(state.vaultStart.y, state.vaultEnd.y));
      state.pos.y = baseLine + arc;

      // Tuck animation pose during vault
      rig.torso.rotation.x = 0.72 * Math.sin(t * Math.PI);
      rig.leftLeg.rotation.x = -0.85 * Math.sin(t * Math.PI);
      rig.rightLeg.rotation.x = 0.65 * Math.sin(t * Math.PI);
      rig.leftArm.rotation.x = -1.2 * Math.sin(t * Math.PI);
      rig.rightArm.rotation.x = -1.2 * Math.sin(t * Math.PI);
      rig.body.position.y = 0;

      if (t >= 1) {
        state.fsm = 'JOG';
        state.grounded = true;
      }
      rig.root.position.copy(state.pos);
      rig.root.rotation.y = state.heading;
      state.fovOffset = THREE.MathUtils.lerp(state.fovOffset, 5.5, dt * 8);
      return;
    }

    // Handle roll recovery after high drop
    if (state.fsm === 'ROLL_RECOVERY') {
      state.rollTimer += dt;
      const t = Math.min(1, state.rollTimer / 0.52);
      const fwdX = Math.sin(state.heading);
      const fwdZ = Math.cos(state.heading);
      state.pos.x += fwdX * 5.2 * (1 - t) * dt;
      state.pos.z += fwdZ * 5.2 * (1 - t) * dt;
      state.pos.y = world.getSurfaceAt(state.pos.x, state.pos.z).y;
      rig.body.rotation.x = t * Math.PI * 2;
      rig.body.position.y = -0.25 * Math.sin(t * Math.PI);
      if (t >= 1) {
        state.fsm = 'IDLE';
        rig.body.rotation.x = 0;
        rig.body.position.y = 0;
      }
      rig.root.position.copy(state.pos);
      rig.root.rotation.y = state.heading;
      return;
    }

    // Movement vector relative to camera yaw
    const moveX = input.moveX; // -1 left, +1 right
    const moveY = input.moveY; // +1 forward, -1 backward
    const mag = Math.min(1, Math.hypot(moveX, moveY));

    const camFwdX = Math.sin(cameraYaw);
    const camFwdZ = Math.cos(cameraYaw);
    const camRightX = -camFwdZ;
    const camRightZ = camFwdX;

    const wishX = camFwdX * moveY + camRightX * moveX;
    const wishZ = camFwdZ * moveY + camRightZ * moveX;
    const wishLen = Math.hypot(wishX, wishZ);
    const dirX = wishLen > 0.01 ? wishX / wishLen : 0;
    const dirZ = wishLen > 0.01 ? wishZ / wishLen : 0;

    // Sprint stamina logic
    const wantsSprint = input.sprint && mag > 0.2 && state.stamina > 2;
    state.sprinting = wantsSprint && !input.strafe;
    if (state.sprinting) {
      state.stamina = Math.max(0, state.stamina - 18 * dt);
    } else {
      state.stamina = Math.min(100, state.stamina + (mag < 0.1 ? 26 : 14) * dt);
    }

    // Target speed & smooth acceleration/deceleration curves
    const maxSpeed = state.sprinting ? 10.2 : (input.strafe ? 4.4 : 6.0);
    const targetVx = dirX * maxSpeed * mag;
    const targetVz = dirZ * maxSpeed * mag;
    const accelRate = mag > 0.05 ? 9.5 : 12.5;
    state.vel.x = THREE.MathUtils.lerp(state.vel.x, targetVx, Math.min(1, dt * accelRate));
    state.vel.z = THREE.MathUtils.lerp(state.vel.z, targetVz, Math.min(1, dt * accelRate));
    state.speed = Math.hypot(state.vel.x, state.vel.z);

    // Turning & momentum-based lean
    if (mag > 0.1) {
      const targetHeading = input.strafe ? cameraYaw : Math.atan2(dirX, dirZ);
      let diff = targetHeading - state.heading;
      while (diff > Math.PI) diff -= Math.PI * 2;
      while (diff < -Math.PI) diff += Math.PI * 2;
      const turnStep = diff * Math.min(1, dt * 11.5);
      state.heading += turnStep;
      state.yawRate = turnStep / Math.max(0.001, dt);
    } else {
      state.yawRate = THREE.MathUtils.lerp(state.yawRate, 0, Math.min(1, dt * 10));
    }
    const targetLean = THREE.MathUtils.clamp(-state.yawRate * 0.055 * (state.speed / 8), -0.22, 0.22);
    state.leanRoll = THREE.MathUtils.lerp(state.leanRoll, targetLean, Math.min(1, dt * 10));

    // Apply horizontal motion
    state.pos.x += state.vel.x * dt;
    state.pos.z += state.vel.z * dt;
    state.pos.x = THREE.MathUtils.clamp(state.pos.x, bounds.minX, bounds.maxX);
    state.pos.z = THREE.MathUtils.clamp(state.pos.z, bounds.minZ, bounds.maxZ);

    // Static collider push-out (unless vaulting over low walls!)
    const r = 0.42;
    for (const box of world.getCollidersNear?.(state.pos.x, state.pos.z, 1) || world.colliders) {
      if (state.pos.y > box.maxY + 0.05) continue;
      if (
        state.pos.x + r > box.minX &&
        state.pos.x - r < box.maxX &&
        state.pos.z + r > box.minZ &&
        state.pos.z - r < box.maxZ
      ) {
        const pushL = (state.pos.x + r) - box.minX;
        const pushR = box.maxX - (state.pos.x - r);
        const pushT = (state.pos.z + r) - box.minZ;
        const pushB = box.maxZ - (state.pos.z - r);
        const minP = Math.min(pushL, pushR, pushT, pushB);
        if (minP === pushL) state.pos.x -= pushL;
        else if (minP === pushR) state.pos.x += pushR;
        else if (minP === pushT) state.pos.z -= pushT;
        else state.pos.z += pushB;
      }
    }

    // Vault detection for prompt & Space trigger
    const vaultHit = findVaultableAhead();
    state.canVault = Boolean(vaultHit && state.grounded);
    if (input.jumpPressed && vaultHit && state.grounded) {
      startVault(vaultHit, onEvent);
      return;
    }

    // On-foot collision vs AI traffic cars — push player out like a solid object
    if (traffic) {
      const cr = 0.9; // effective collision radius (player + half car width)
      for (const other of traffic.cars) {
        const dx = state.pos.x - other.pos.x;
        const dz = state.pos.z - other.pos.z;
        const dist = Math.hypot(dx, dz);
        if (dist < cr + other.halfW && dist > 0.01 && Math.abs(state.pos.y - other.pos.y) < 1.5) {
          const nx = dx / dist;
          const nz = dz / dist;
          const overlap = (cr + other.halfW) - dist;
          state.pos.x += nx * overlap;
          state.pos.z += nz * overlap;
          // Absorb some velocity on hit
          state.vel.x = state.vel.x * 0.3 + nx * Math.min(4, other.speed * 0.5);
          state.vel.z = state.vel.z * 0.3 + nz * Math.min(4, other.speed * 0.5);
        }
      }
    }

    // Ground height & slope-aware vertical movement
    const surf = world.getSurfaceAt(state.pos.x, state.pos.z, state.pos.y);
    state.surfaceType = surf.surfaceType;

    if (input.jumpPressed && state.grounded) {
      state.verticalVel = 7.4;
      state.grounded = false;
      state.fallPeakVel = 0;
      state.fsm = 'JUMP';
    }

    if (!state.grounded) {
      state.verticalVel -= 19.5 * dt;
      state.fallPeakVel = Math.min(state.fallPeakVel, state.verticalVel);
      state.pos.y += state.verticalVel * dt;
      if (state.pos.y <= surf.y) {
        state.pos.y = surf.y;
        state.grounded = true;
        // Trigger Roll Recovery from big drops!
        if (state.fallPeakVel < -7.8) {
          state.fsm = 'ROLL_RECOVERY';
          state.rollTimer = 0;
          particles.emitDustOrSpray(state.pos.x, state.pos.y, state.pos.z, state.surfaceType, 1.4);
          onEvent?.('roll', 75);
        }
        state.verticalVel = 0;
        state.fallPeakVel = 0;
      }
    } else {
      state.pos.y = THREE.MathUtils.lerp(state.pos.y, surf.y, Math.min(1, dt * 18));
    }

    // Update FSM label
    if (state.grounded && state.fsm !== 'ROLL_RECOVERY') {
      if (state.speed < 0.35) state.fsm = 'IDLE';
      else if (input.strafe) state.fsm = 'STRAFE';
      else if (state.sprinting) state.fsm = 'SPRINT';
      else state.fsm = 'JOG';
    } else if (!state.grounded && state.verticalVel < -1.0) {
      state.fsm = 'FALL';
    }

    // FOV Kick for Sprint
    const targetFov = state.sprinting ? 10.5 : (state.speed > 4 ? 2.5 : 0);
    state.fovOffset = THREE.MathUtils.lerp(state.fovOffset, targetFov, Math.min(1, dt * 6));

    // Dual-Foot Slope-Aware IK Probes
    const rightX = Math.cos(state.heading);
    const rightZ = -Math.sin(state.heading);
    const footSpread = 0.16;
    const leftFootH = world.getSurfaceAt(state.pos.x - rightX * footSpread, state.pos.z - rightZ * footSpread).y;
    const rightFootH = world.getSurfaceAt(state.pos.x + rightX * footSpread, state.pos.z + rightZ * footSpread).y;
    const footDelta = THREE.MathUtils.clamp(rightFootH - leftFootH, -0.28, 0.28);

    // Animation blending (Idle breath, Jog, Sprint, Strafe, Jump)
    if (state.fsm === 'IDLE') {
      state.animPhase += dt * 2.2;
      const breath = Math.sin(state.animPhase) * 0.02;
      rig.body.position.y = breath;
      rig.torso.rotation.x = 0.03;
      rig.leftLeg.rotation.x = THREE.MathUtils.lerp(rig.leftLeg.rotation.x, 0, dt * 10);
      rig.rightLeg.rotation.x = THREE.MathUtils.lerp(rig.rightLeg.rotation.x, 0, dt * 10);
      rig.leftArm.rotation.x = THREE.MathUtils.lerp(rig.leftArm.rotation.x, 0.04, dt * 10);
      rig.rightArm.rotation.x = THREE.MathUtils.lerp(rig.rightArm.rotation.x, -0.04, dt * 10);
      // Apply Foot-IK vertical lift on stairs/curbs while standing!
      rig.leftLeg.position.y = 0.86 + Math.max(0, -footDelta) * 0.65;
      rig.rightLeg.position.y = 0.86 + Math.max(0, footDelta) * 0.65;
    } else if (!state.grounded) {
      rig.torso.rotation.x = 0.18;
      rig.leftLeg.rotation.x = -0.35;
      rig.rightLeg.rotation.x = 0.42;
      rig.leftArm.rotation.x = -0.5;
      rig.rightArm.rotation.x = 0.35;
    } else {
      const freq = state.sprinting ? 14.5 : 9.8;
      state.animPhase += dt * freq * (0.4 + Math.min(1, state.speed / 6) * 0.6);
      const swing = Math.sin(state.animPhase) * (state.sprinting ? 0.92 : 0.62);
      const bob = Math.abs(Math.cos(state.animPhase)) * (state.sprinting ? 0.095 : 0.055);
      rig.body.position.y = bob;
      rig.torso.rotation.x = state.sprinting ? 0.24 : 0.1;
      rig.leftLeg.rotation.x = swing;
      rig.rightLeg.rotation.x = -swing;
      rig.leftArm.rotation.x = -swing * 0.9;
      rig.rightArm.rotation.x = swing * 0.9;
      rig.leftLeg.position.y = 0.86 + Math.max(0, -footDelta) * 0.55;
      rig.rightLeg.position.y = 0.86 + Math.max(0, footDelta) * 0.55;

      // Subtle footsteps dust / wet splashes
      state.stepTimer += dt;
      if (state.stepTimer > (state.sprinting ? 0.24 : 0.36)) {
        state.stepTimer = 0;
        if (state.surfaceType === 'sand' || state.surfaceType === 'gravel' || state.surfaceType === 'wet') {
          particles.emitDustOrSpray(state.pos.x, state.pos.y, state.pos.z, state.surfaceType, 0.45);
        }
        onEvent?.('step', state.sprinting ? 1 : 0);
      }
    }

    // Apply momentum turning lean + ground slope roll
    rig.body.rotation.z = state.leanRoll + footDelta * 0.18;
    rig.root.position.copy(state.pos);
    rig.root.rotation.y = state.heading;
  }

  return { state, update };
}

function buildCharacterRig() {
  const root = new THREE.Group();
  const body = new THREE.Group();
  root.add(body);

  const jacketMat = new THREE.MeshStandardMaterial({ color: 0x181e28, roughness: 0.55 });
  const coralMat = new THREE.MeshStandardMaterial({ color: 0xf4978e, roughness: 0.4 });
  const tealMat = new THREE.MeshStandardMaterial({ color: 0x2a9d8f, roughness: 0.5 });
  const skinMat = new THREE.MeshStandardMaterial({ color: 0xdca580, roughness: 0.68 });
  const pantsMat = new THREE.MeshStandardMaterial({ color: 0x283240, roughness: 0.72 });
  const shoeMat = new THREE.MeshStandardMaterial({ color: 0xf4f6f9, roughness: 0.5 });

  // Torso (jacket with coral shoulder stripe)
  const torso = new THREE.Group();
  torso.position.set(0, 0.92, 0);
  const chest = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.58, 0.26), jacketMat);
  chest.position.y = 0.28;
  chest.castShadow = true;
  torso.add(chest);
  const shirt = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.44, 0.28), tealMat);
  shirt.position.set(0, 0.25, 0.01);
  torso.add(shirt);
  const collar = new THREE.Mesh(new THREE.BoxGeometry(0.48, 0.08, 0.28), coralMat);
  collar.position.y = 0.56;
  torso.add(collar);

  // Head + retro shades
  const head = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.28, 0.26), skinMat);
  head.position.y = 0.76;
  head.castShadow = true;
  torso.add(head);
  const shades = new THREE.Mesh(new THREE.BoxGeometry(0.27, 0.08, 0.06), jacketMat);
  shades.position.set(0, 0.78, 0.13);
  torso.add(shades);
  const hair = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.11, 0.28), new THREE.MeshStandardMaterial({ color: 0x221c18 }));
  hair.position.set(0, 0.89, -0.01);
  torso.add(hair);

  // Arms
  const makeArm = (sx) => {
    const g = new THREE.Group();
    g.position.set(sx * 0.31, 0.52, 0);
    const arm = new THREE.Mesh(new THREE.BoxGeometry(0.13, 0.52, 0.13), jacketMat);
    arm.position.y = -0.24;
    arm.castShadow = true;
    g.add(arm);
    const cuff = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.1, 0.12), skinMat);
    cuff.position.y = -0.52;
    g.add(cuff);
    torso.add(g);
    return g;
  };
  const leftArm = makeArm(-1);
  const rightArm = makeArm(1);
  body.add(torso);

  // Legs with IK pivot at hip
  const makeLeg = (sx) => {
    const g = new THREE.Group();
    g.position.set(sx * 0.13, 0.86, 0);
    const leg = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.76, 0.17), pantsMat);
    leg.position.y = -0.38;
    leg.castShadow = true;
    g.add(leg);
    const shoe = new THREE.Mesh(new THREE.BoxGeometry(0.17, 0.12, 0.26), shoeMat);
    shoe.position.set(0, -0.8, 0.04);
    g.add(shoe);
    body.add(g);
    return g;
  };
  const leftLeg = makeLeg(-1);
  const rightLeg = makeLeg(1);

  return { root, body, torso, leftArm, rightArm, leftLeg, rightLeg };
}
