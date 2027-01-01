import * as THREE from 'three';
import { WORLD_BOUNDS } from './world.js';
import { GARAGE_PAINTS, GARAGE_RIMS, normalizeGarage } from '../garage-options.js';
import { vehicleModel, longitudinalAcceleration } from '../vehicle-models.js';
import { buildCityTrafficVehicle } from './city-vehicles.js';
import { createContactMaterial } from './visual-surfaces.js';
import { addVehicleDetails } from './vehicle-details.js';
import { vehicleBoxContact } from './vehicle-collision.js';
import { footprintContact } from './traffic-motion.js';
import { createHeadlightProjection } from './headlight-projection.js';
import { vehicleSmokeEmission } from './vehicle-smoke.js';
import { createVehicleDeformation } from './vehicle-deformation.js';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';

/**
 * Next-Gen Sculpted Supercar Controller (VICE GT — Clearcoat PBR + Aero Kit)
 * - Extruded aerodynamic wedge silhouette with beveled fenders & diffuser
 * - MeshPhysicalMaterial automotive clearcoat paint reflecting the golden-hour sky
 * - Detailed 5-spoke alloy rims with coral brake calipers, side mirrors, twin exhaust, GT wing
 * - Semi-transparent curved cockpit canopy showing dashboard, steering wheel & seated driver
 * - Grounded contact shadow + subtle headlight projection cones onto wet asphalt
 * - Full 4-corner spring-damper suspension, weight transfer, drift assist & damage deformation
 */
export function createVehicleController(scene, world, particles) {
  const bounds = world.bounds || WORLD_BOUNDS;
  const car = buildSportsCoupe();
  const damageVisuals = new Map([['gt', createVehicleDeformation(car.chassis, car.paintMat, 2.14, 4.7, 0.9)]]);
  const gtParts = [...car.root.children], alternatives = new Map();
  let model = vehicleModel('gt');
  let garageChoice = null;
  function setModel(id) {
    const next = vehicleModel(id);
    if (next.id !== 'gt' && !alternatives.has(next.id)) {
      const visual = buildCityTrafficVehicle(parseInt(next.color.slice(1), 16), next.spec);
      addVehicleDetails(visual.group, next.spec, visual.paintMat);
      damageVisuals.set(next.id, createVehicleDeformation(visual.group, visual.paintMat, next.spec.w, next.spec.len, next.spec.h));
      if (next.id === 'van') {
        const shadow = new THREE.Mesh(new THREE.PlaneGeometry(3.3, next.spec.len * 1.35).rotateX(-Math.PI / 2), createContactMaterial());
        shadow.position.y = 0.055; visual.group.add(shadow);
      }
      visual.group.traverse(part => {
        if (part.isMesh && !part.material.transparent) { part.castShadow = true; part.receiveShadow = true; }
      });
      alternatives.set(next.id, visual); car.root.add(visual.group);
    }
    model = next;
    damageVisuals.get(model.id)?.update(state.damage);
    if (garageChoice) applyVisualCustomization(garageChoice);
    gtParts.forEach(part => { part.visible = model.id === 'gt'; });
    for (const [key, visual] of alternatives) visual.group.visible = key === model.id;
    return model.id;
  }
  function getGtPreview() {
    const preview = car.root.clone(true);
    for (const [i, part] of preview.children.entries()) {
      if (i < gtParts.length) part.visible = true;
      else part.visible = false;
      if (part.isLight) part.intensity = 0;
    }
    return preview;
  }
  scene.add(car.root);
  const lightRig = new THREE.Group();
  const roadLight = new THREE.SpotLight(0xffe6bd, 0, 42, 0.29, 0.65, 2);
  const lightTarget = new THREE.Object3D();
  lightRig.add(roadLight, lightTarget); car.root.add(lightRig); roadLight.target = lightTarget;
  const projectedBeam = createHeadlightProjection(car.root, 2.3);
  let headlightsOn = false;

  const state = {
    mesh: car.root,
    pos: new THREE.Vector3(6.8, 0.04, 14),
    vel: new THREE.Vector3(),
    heading: Math.PI, // Facing North (-Z) along wide Main Blvd Gulberg
    yawRate: 0,
    steerAngle: 0,
    speed: 0,
    forwardSpeed: 0,
    lateralSpeed: 0,
    slipAngle: 0,
    rpm: 0.12,
    gear: 1,
    grounded: true,
    pitch: 0,
    roll: 0,
    pitchVel: 0,
    rollVel: 0,
    verticalVel: 0,
    drifting: false,
    driftScore: 0,
    driftBank: 0,
    surfaceType: 'asphalt',
    gripMultiplier: 1.0,
    damage: { front: 0, rear: 0, left: 0, right: 0 },
    health: 100,
    hitShake: 0,
    lastHitTime: 0,
    skidTimer: 0,
  };

  car.root.position.copy(state.pos);
  car.root.rotation.y = state.heading;
  car.seatedDriver.visible = false;

  const gtWheelLocal = [
    { x: -1.0, z: 1.48, front: true },  // FL
    { x: 1.0, z: 1.48, front: true },   // FR
    { x: -1.02, z: -1.42, front: false }, // RL
    { x: 1.02, z: -1.42, front: false },  // RR
  ];
  const surfaceCache = new Map();
  let cachedWet = null;
  function surfaceAt(x, z, y) {
    const wet = world.wetness > 0.48;
    if (cachedWet !== wet || surfaceCache.size > 96) { surfaceCache.clear(); cachedWet = wet; }
    const key = Math.round(x * 10) + ',' + Math.round(z * 10) + ',' + Math.round(y * 10);
    if (!surfaceCache.has(key)) surfaceCache.set(key, world.getSurfaceAt(x, z, y));
    return surfaceCache.get(key);
  }

  function update(dt, input, active, traffic, onEvent) {
    // Substeps keep high-speed motion and suspension stable.
    const steps = Math.max(1, Math.ceil(dt / Math.min(1 / 60, 1 / Math.max(1, state.speed))));
    for (let step = 0; step < steps; step++) updateStep(dt / steps, input, active, traffic, onEvent);
  }

  function updateStep(dt, input, active, traffic, onEvent) {
    const throttle = active ? input.throttle : 0;
    const brake = active ? input.brake : 0;
    const steerInput = active ? input.steer : 0;
    const handbrake = active ? input.handbrake : false;

    const fwd = new THREE.Vector3(Math.sin(state.heading), 0, Math.cos(state.heading));
    const right = new THREE.Vector3(fwd.z, 0, -fwd.x);

    let vFwd = state.vel.dot(fwd);
    let vLat = state.vel.dot(right);

    // 4-corner suspension raycasts
    let avgY = 0;
    const avgNormal = new THREE.Vector3();
    let avgGrip = 0;
    const spec = model.spec;
    const wheelLocal = model.id === 'gt' ? gtWheelLocal : [
      { x: -spec.w * 0.49, z: model.wheelbase / 2, front: true },
      { x: spec.w * 0.49, z: model.wheelbase / 2, front: true },
      { x: -spec.w * 0.49, z: -model.wheelbase / 2, front: false },
      { x: spec.w * 0.49, z: -model.wheelbase / 2, front: false },
    ];
    const cornerHits = [];
    for (let i = 0; i < 4; i++) {
      const wl = wheelLocal[i];
      const wx = state.pos.x + right.x * wl.x + fwd.x * wl.z;
      const wz = state.pos.z + right.z * wl.x + fwd.z * wl.z;
      const hit = surfaceAt(wx, wz, state.pos.y);
      cornerHits.push({ wx, wz, hit });
      avgY += hit.y;
      avgNormal.add(hit.normal);
      avgGrip += hit.grip;
    }
    avgY /= 4;
    avgNormal.normalize();
    avgGrip /= 4;

    const centerSurf = surfaceAt(state.pos.x, state.pos.z, state.pos.y);
    state.surfaceType = centerSurf.surfaceType;
    state.gripMultiplier = avgGrip;

    const rideHeight = 0.04;
    if (state.pos.y <= avgY + rideHeight + 0.14 && state.verticalVel <= 2.5) {
      state.grounded = true;
      state.pos.y = THREE.MathUtils.lerp(state.pos.y, avgY + rideHeight, Math.min(1, dt * 16));
      state.verticalVel = 0;
    } else {
      state.grounded = false;
      state.verticalVel -= 19.5 * dt;
      state.pos.y += state.verticalVel * dt;
      if (state.pos.y < avgY + rideHeight) {
        state.pos.y = avgY + rideHeight;
        state.pitchVel += Math.min(0.6, Math.abs(state.verticalVel) * 0.04);
        state.verticalVel = 0;
        state.grounded = true;
      }
    }

    // Steering response
    const targetSteer = -steerInput * (model.steering / (1 + Math.abs(vFwd) * 0.028));
    state.steerAngle = THREE.MathUtils.lerp(state.steerAngle, targetSteer, Math.min(1, dt * 10));

    // Longitudinal acceleration & braking
    const maxFwdSpeed = model.maxSpeed;
    const maxRevSpeed = -14;
    let longAccel = 0;
    if (state.grounded) {
      const rolling = state.surfaceType === 'sand' ? 1.8 : state.surfaceType === 'gravel' ? 1.1 : 0.24;
      longAccel = longitudinalAcceleration(model, vFwd, throttle, brake, rolling, avgGrip);
      if (handbrake && Math.abs(vFwd) > 0.6) longAccel -= Math.sign(vFwd) * 11.0;
    }
    vFwd = THREE.MathUtils.clamp(vFwd + longAccel * dt, maxRevSpeed, maxFwdSpeed);

    // Slip angle & Drift assist
    const slipAngle = Math.atan2(vLat, Math.max(2.5, Math.abs(vFwd)));
    state.slipAngle = slipAngle;
    const lateralGripBase = handbrake ? 2.1 : 8.8;
    const effectiveLatGrip = lateralGripBase * avgGrip * model.grip * (state.grounded ? 1 : 0.1);

    const speedFactor = THREE.MathUtils.clamp(Math.abs(vFwd) / 6.5, 0, 1);
    const dirSign = vFwd >= -0.2 ? 1 : -1;
    let targetYaw = Math.tan(state.steerAngle) * Math.abs(vFwd) / model.wheelbase * speedFactor * dirSign;
    if (handbrake && Math.abs(vFwd) > 7 && Math.abs(steerInput) > 0.1) targetYaw *= 1.48;
    // Limit cornering to the available tyre grip on the current surface.
    const maxYaw = (9.81 * avgGrip * (handbrake ? 1.35 : 1.1)) / Math.max(3, Math.abs(vFwd));
    targetYaw = THREE.MathUtils.clamp(targetYaw, -maxYaw, maxYaw);
    const driftAssist = Math.abs(slipAngle) > 0.18 ? -Math.sign(vLat) * 0.22 * avgGrip : 0;
    state.yawRate = THREE.MathUtils.lerp(state.yawRate, targetYaw + driftAssist, Math.min(1, dt * (handbrake ? 5.2 : 8.2)));
    state.heading += state.yawRate * dt;
    vLat *= Math.exp(-effectiveLatGrip * dt);

    const nFwd = new THREE.Vector3(Math.sin(state.heading), 0, Math.cos(state.heading));
    const nRight = new THREE.Vector3(nFwd.z, 0, -nFwd.x);
    state.vel.set(nFwd.x * vFwd + nRight.x * vLat, 0, nFwd.z * vFwd + nRight.z * vLat);
    state.pos.x = THREE.MathUtils.clamp(state.pos.x + state.vel.x * dt, bounds.minX, bounds.maxX);
    state.pos.z = THREE.MathUtils.clamp(state.pos.z + state.vel.z * dt, bounds.minZ, bounds.maxZ);

    // Resolve the oriented body footprint against static world geometry.
    const halfWidth = model.id === 'gt' ? 1.07 : model.spec.w / 2;
    const halfLength = model.id === 'gt' ? 2.35 : model.spec.len / 2;
    for (const box of world.getCollidersNear?.(state.pos.x, state.pos.z, 4.5) || world.colliders) {
      if (state.pos.y > box.maxY + 0.2) continue;
      const contact = vehicleBoxContact(state.pos.x, state.pos.z, state.heading, halfWidth, halfLength, box);
      if (!contact) continue;
      const { nx, nz, depth } = contact;
      state.pos.x += nx * (depth + 0.002);
      state.pos.z += nz * (depth + 0.002);
      const normalSpeed = state.vel.x * nx + state.vel.z * nz;
      if (normalSpeed < 0) {
        if (normalSpeed < -2.2) registerCollision(nx, nz, -normalSpeed, onEvent);
        state.vel.x = (state.vel.x - 1.08 * normalSpeed * nx) * 0.92;
        state.vel.z = (state.vel.z - 1.08 * normalSpeed * nz) * 0.92;
      }
    }

    // Ignore unspawned traffic and resolve oriented body footprints.
    if (traffic) {
      for (const other of traffic.cars) {
        if (other.from === -1 || Math.abs(state.pos.y - other.pos.y) >= 2) continue;
        if (Math.hypot(state.pos.x - other.pos.x, state.pos.z - other.pos.z) > halfLength + other.halfLen + 2) continue;
        const contact = footprintContact(
          { x: state.pos.x, z: state.pos.z, heading: state.heading, halfLen: halfLength, halfW: halfWidth },
          { x: other.pos.x, z: other.pos.z, heading: other.heading, halfLen: other.halfLen, halfW: other.halfW });
        if (!contact) continue;
        const { nx, nz, depth } = contact;
        state.pos.x += nx * (depth + 0.003);
        state.pos.z += nz * (depth + 0.003);
        const otherVx = Math.sin(other.heading) * other.speed;
        const otherVz = Math.cos(other.heading) * other.speed;
        const closing = (state.vel.x - otherVx) * nx + (state.vel.z - otherVz) * nz;
        if (closing < 0) {
          traffic.applyBump(other, -nx * 4.5, -nz * 4.5, -closing);
          if (closing < -3.5) registerCollision(nx, nz, -closing, onEvent);
          state.vel.x -= 1.05 * closing * nx;
          state.vel.z -= 1.05 * closing * nz;
        }
      }
    }

    // Weight transfer pitch & body roll
    const targetPitch = THREE.MathUtils.clamp(-longAccel * 0.004, -0.07, 0.07);
    const latAccel = vFwd * state.yawRate;
    const targetRoll = THREE.MathUtils.clamp(latAccel * 0.0045 * model.roll, -0.085, 0.085);

    state.pitchVel += (targetPitch - state.pitch) * 44 * dt;
    state.pitchVel *= Math.exp(-8.5 * dt);
    state.pitch += state.pitchVel * dt;

    state.rollVel += (targetRoll - state.roll) * 48 * dt;
    state.rollVel *= Math.exp(-8.8 * dt);
    state.roll += state.rollVel * dt;

    state.hitShake = Math.max(0, state.hitShake - dt * 1.8);
    state.forwardSpeed = vFwd;
    state.lateralSpeed = vLat;
    state.speed = Math.hypot(vFwd, vLat);

    // Gear & RPM telemetry
    const mph = state.speed * 2.237;
    if (vFwd < -0.5) {
      state.gear = 'R';
      state.rpm = THREE.MathUtils.clamp(Math.abs(vFwd) / 14, 0.15, 0.9);
    } else if (state.speed < 0.8) {
      state.gear = 'N';
      state.rpm = 0.14 + throttle * 0.25;
    } else {
      const g = Math.min(6, Math.max(1, Math.floor(mph / 20) + 1));
      state.gear = String(g);
      const gearMin = (g - 1) * 18;
      state.rpm = THREE.MathUtils.clamp((mph - gearMin) / 24 + 0.2, 0.22, 0.98);
    }

    // Drift banking
    const isDriftingNow = state.grounded && Math.abs(vFwd) > 8.5 && (Math.abs(vLat) > 2.8 || (handbrake && Math.abs(steerInput) > 0.2));
    if (isDriftingNow) {
      state.drifting = true;
      state.driftBank += (Math.abs(vLat) * 14 + state.speed * 1.4) * dt;
    } else {
      if (state.drifting && state.driftBank >= 40) onEvent?.('driftBank', Math.round(state.driftBank));
      state.drifting = false;
      state.driftBank = 0;
    }

    // Particles & skid marks
    state.skidTimer += dt;
    if (state.grounded && (state.drifting || state.speed > 9) && state.skidTimer >= 0.045) {
      state.skidTimer = 0;
      const rearL = cornerHits[2];
      const rearR = cornerHits[3];
      if (state.drifting || state.surfaceType === 'sand' || state.surfaceType === 'gravel' || state.surfaceType === 'wet') {
        particles.emitDustOrSpray(rearL.wx, rearL.hit.y, rearL.wz, state.surfaceType, state.speed / 30);
        particles.emitDustOrSpray(rearR.wx, rearR.hit.y, rearR.wz, state.surfaceType, state.speed / 30);
      }
      if (state.drifting && (state.surfaceType === 'asphalt' || state.surfaceType === 'wet')) {
        particles.addSkidMark(rearL.wx, rearL.hit.y, rearL.wz, state.heading, 1.15);
        particles.addSkidMark(rearR.wx, rearR.hit.y, rearR.wz, state.heading, 1.15);
      }
    }

    // Emit damage smoke once per interval, from the bonnet.
    const bodyLength = model.id === 'gt' ? 4.7 : model.spec.len;
    state.smokeTimer = (state.smokeTimer || 0) + dt;
    if (state.health < 50 && state.smokeTimer > (state.health < 25 ? 0.08 : 0.22)) {
      state.smokeTimer = 0;
      particles.emit({ ...vehicleSmokeEmission(state.pos, state.heading, state.vel, false, bodyLength),
        count: 1, spread: 0.18, spreadY: 0.02, randV: 0.4, life: 0.65, color: [0.28, 0.29, 0.31] });
    }
    state.exhaustTimer = (state.exhaustTimer || 0) + dt;
    if (active && throttle > 0.2 && state.exhaustTimer > 0.12) {
      state.exhaustTimer = 0;
      const side = Math.random() < 0.5 ? -0.45 : 0.45;
      particles.emit({ ...vehicleSmokeEmission(state.pos, state.heading, state.vel, true, bodyLength, side),
        count: 1, spread: 0.12, spreadY: 0.02, randV: 0.28, life: 0.38, color: [0.49, 0.50, 0.51] });
    }

    // Sync transforms
    car.root.position.copy(state.pos);
    car.root.rotation.set(0, state.heading, 0);
    const dark = headlightsOn;

    const slopePitch = Math.atan2(avgNormal.z * nFwd.z + avgNormal.x * nFwd.x, avgNormal.y);
    car.chassis.rotation.x = state.pitch + slopePitch * 0.85;
    car.chassis.rotation.z = state.roll;
    const lampZ = model.id === 'gt' ? 2.26 : model.id === 'van' ? 2.3 : model.spec.len / 2 + 0.12;
    const lampY = model.id === 'gt' ? 0.62 : model.id === 'van' ? 0.95 : 0.74;
    lightRig.rotation.set(state.pitch + slopePitch * 0.85, 0, state.roll);
    roadLight.position.set(0, lampY, lampZ);
    lightTarget.position.set(0, 0.03, lampZ + 19);
    roadLight.intensity = dark ? 420 : 0;
    projectedBeam.visible = dark;
    projectedBeam.position.z = lampZ + 9;
    projectedBeam.position.y = 0.045 - Math.sin(slopePitch) * (lampZ + 9);
    projectedBeam.rotation.x = slopePitch;
    for (const visual of alternatives.values()) {
      visual.group.rotation.x = state.pitch + slopePitch * 0.85;
      visual.group.rotation.z = state.roll;
    }

    for (let i = 0; i < 4; i++) {
      const wGroup = car.wheelGroups[i];
      const wSpin = car.wheelSpins[i];
      const hitY = cornerHits[i].hit.y;
      const travel = THREE.MathUtils.clamp(hitY - state.pos.y, -0.18, 0.22);
      wGroup.position.y = 0.40 + travel * 0.65;
      if (wheelLocal[i].front) wGroup.rotation.y = state.steerAngle;
      wSpin.rotation.x += vFwd * dt * 2.5;
    }

    const selectedVisual = alternatives.get(model.id);
    if (selectedVisual?.wheels) {
      selectedVisual.wheels.forEach((wheel, i) => {
        wheel.rotation.order = 'YXZ';
        wheel.rotation.y = i < 2 ? state.steerAngle : 0;
        wheel.rotation.x += vFwd * dt / 0.35;
      });
    }

    // Windshield wipers sweep in rain/puddles + animated driver arms!
    const wiperSweep = world.wetness > 0.72 ? Math.sin(performance.now() * 0.008) * 0.55 : 0;
    car.wiperL.rotation.z = wiperSweep;
    car.wiperR.rotation.z = wiperSweep;
    car.steeringWheel.rotation.z = state.steerAngle * 2.2;
    car.driverArms.rotation.z = state.steerAngle * 1.1;
    const brakingVis = brake > 0.1 || handbrake;
    car.tailMat.emissiveIntensity = brakingVis ? 4.2 : 1.5;
    for (const visual of alternatives.values()) {
      visual.brakeMat.emissiveIntensity = brakingVis ? 4.2 : 1.5;
      visual.headMat.emissiveIntensity = dark ? 3.8 : 1.5;
    }

    // Damage zone visual offsets
    car.frontSplitter.position.z = 2.22 - state.damage.front * 0.15;
    car.rearDiffuser.position.z = -2.26 + state.damage.rear * 0.15;
    car.leftSkirt.position.x = -1.03 + state.damage.left * 0.08;
    car.rightSkirt.position.x = 1.03 - state.damage.right * 0.08;
  }

  function registerCollision(nx, nz, impactSpeed, onEvent) {
    const now = performance.now();
    if (now - state.lastHitTime < 180) return;
    state.lastHitTime = now;

    const fwd = new THREE.Vector3(Math.sin(state.heading), 0, Math.cos(state.heading));
    const right = new THREE.Vector3(fwd.z, 0, -fwd.x);
    const localF = -(nx * fwd.x + nz * fwd.z);
    const localR = -(nx * right.x + nz * right.z);
    const amt = THREE.MathUtils.clamp(impactSpeed * 0.055, 0.06, 0.8);

    if (Math.abs(localF) >= Math.abs(localR)) {
      if (localF > 0) state.damage.front = Math.min(1, state.damage.front + amt);
      else state.damage.rear = Math.min(1, state.damage.rear + amt);
    } else {
      if (localR > 0) state.damage.right = Math.min(1, state.damage.right + amt);
      else state.damage.left = Math.min(1, state.damage.left + amt);
    }
    state.health = Math.max(0, state.health - Math.round(impactSpeed * 0.7));
    damageVisuals.get(model.id)?.update(state.damage);
    state.hitShake = Math.min(1, impactSpeed * 0.045);
    particles.emitSparks(state.pos.x - nx * 1.4, state.pos.y + 0.65, state.pos.z - nz * 1.4, Math.min(20, Math.round(impactSpeed * 1.3)));
    if (impactSpeed > 5) {
      particles.emit({ x: state.pos.x - nx * 1.5, y: state.pos.y + 0.55, z: state.pos.z - nz * 1.5,
        count: Math.min(12, Math.round(impactSpeed * 0.6)), spread: 0.3, vy: 1.5,
        vx: nx * 1.2, vz: nz * 1.2, randV: 3.5, life: 0.6, gravity: 9,
        color: [0.38, 0.35, 0.3] });
    }
    onEvent?.('collision', impactSpeed);
  }

  function repair() {
    state.damage = { front: 0, rear: 0, left: 0, right: 0 };
    state.health = 100;
    for (const visual of damageVisuals.values()) visual.update(state.damage);
  }

  function setDriverVisible(visible) {
    car.seatedDriver.visible = visible;
  }

  function setHeadlights(on) {
    headlightsOn = on;
    car.headMat.emissiveIntensity  = on ? 3.8 : (world.wetness > 0.35 ? 3.2 : 1.9);
    car.headGlowMat.opacity        = on ? 0.42 : (world.wetness > 0.35 ? 0.28 : 0.12);
  }

  function getDoorPosition() {
    const right = new THREE.Vector3(Math.cos(state.heading), 0, -Math.sin(state.heading));
    return new THREE.Vector3(
      state.pos.x - right.x * 2.15,
      world.getSurfaceAt(state.pos.x - right.x * 2.15, state.pos.z - right.z * 2.15).y,
      state.pos.z - right.z * 2.15
    );
  }

  function setCustomization(options) {
    const choice = normalizeGarage(options);
    garageChoice = choice;
    applyVisualCustomization(choice);
  }
  function applyVisualCustomization(choice) {
    car.paintMat.color.setHex(GARAGE_PAINTS[choice.paint]);
    car.rimMat.color.setHex(GARAGE_RIMS[choice.rims]);
    car.wingParts.forEach(part => { part.visible = choice.spoiler; });
    const visual = alternatives.get(model.id);
    if (visual?.paintMat) visual.paintMat.color.setHex(GARAGE_PAINTS[choice.paint]);
    if (visual?.rimMat) visual.rimMat.color.setHex(GARAGE_RIMS[choice.rims]);
  }
  return { state, update, repair, getDoorPosition, setDriverVisible, setHeadlights, setCustomization,
    setModel, getModel: () => model.id, getGtPreview };
}

function buildSportsCoupe() {
  const root = new THREE.Group();
  const chassis = new THREE.Group();
  root.add(chassis);

  // Automotive Clearcoat PBR Paint (true glossy sky & golden-sun reflections!)
  const paintMat = new THREE.MeshPhysicalMaterial({
    color: 0xff3b5c, // vivid Vice sunset crimson-coral metallic
    metalness: 0.72,
    roughness: 0.16,
    clearcoat: 1.0,
    clearcoatRoughness: 0.05,
    envMapIntensity: 1.75,
  });
  const carbonMat = new THREE.MeshPhysicalMaterial({
    color: 0x161a22,
    metalness: 0.35,
    roughness: 0.38,
    clearcoat: 0.6,
    clearcoatRoughness: 0.2,
  });
  const accentMat = new THREE.MeshPhysicalMaterial({
    color: 0xffc857, // golden racing stripe & aero trim
    metalness: 0.65,
    roughness: 0.18,
    clearcoat: 0.9,
  });
  const glassMat = new THREE.MeshPhysicalMaterial({
    color: 0x0b1622,
    metalness: 0.2,
    roughness: 0.04,
    clearcoat: 1.0,
    clearcoatRoughness: 0.02,
    transparent: true,
    opacity: 0.62,
    envMapIntensity: 2.0,
  });
  const chromeMat = new THREE.MeshStandardMaterial({ color: 0xeaf0f6, metalness: 0.95, roughness: 0.08 });
  const headMat = new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: 0xfff0d0, emissiveIntensity: 2.6 });
  const tailMat = new THREE.MeshStandardMaterial({ color: 0xff2a44, emissive: 0xff1e38, emissiveIntensity: 2.4 });

  // Grounded soft contact shadow directly underneath chassis
  const shadowTex = makeSoftShadowTexture();
  const contactShadow = new THREE.Mesh(
    new THREE.PlaneGeometry(2.85, 5.4),
    new THREE.MeshBasicMaterial({ map: shadowTex, transparent: true, opacity: 0.65, depthWrite: false })
  );
  contactShadow.rotation.x = -Math.PI / 2;
  contactShadow.position.y = 0.02;
  root.add(contactShadow);

  // Subtle projected headlight glow pools on wet asphalt
  const headGlowTex = makeHeadlightGlowTexture();
  const headGlowMat = new THREE.MeshBasicMaterial({
    map: headGlowTex,
    transparent: true,
    opacity: 0.24,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const headGlow = new THREE.Mesh(new THREE.PlaneGeometry(4.2, 8.5), headGlowMat);
  headGlow.rotation.x = -Math.PI / 2;
  headGlow.position.set(0, 0.035, 6.2);
  // The shared aligned road projection is added by the controller.

  // 1. Sculpted Aerodynamic Lower Body via ExtrudeGeometry (side profile extruded along X)
  const bodyShape = new THREE.Shape();
  bodyShape.moveTo(-2.22, 0.34); // rear bumper bottom
  bodyShape.lineTo(2.14, 0.30);  // front nose bottom
  bodyShape.quadraticCurveTo(2.30, 0.44, 2.22, 0.64); // sculpted front bumper nose
  bodyShape.quadraticCurveTo(1.70, 0.86, 0.82, 0.90); // sloped hood crest
  bodyShape.lineTo(-0.85, 0.96); // beltline sweeping rearward
  bodyShape.quadraticCurveTo(-1.82, 1.04, -2.22, 0.96); // muscular rear haunch
  bodyShape.lineTo(-2.28, 0.46); // rear fascia
  bodyShape.closePath();

  const bodyGeo = new THREE.ExtrudeGeometry(bodyShape, {
    depth: 1.88,
    bevelEnabled: true,
    bevelThickness: 0.14,
    bevelSize: 0.08,
    bevelSegments: 4,
    curveSegments: 16,
  });
  bodyGeo.center();
  // Rotate so profile runs along Z (+Z front, -Z rear) and width spans X
  bodyGeo.rotateY(-Math.PI / 2);
  const sculptedBody = new THREE.Mesh(bodyGeo, paintMat);
  sculptedBody.position.set(0, 0.66, 0);
  sculptedBody.castShadow = true;
  sculptedBody.receiveShadow = true;
  chassis.add(sculptedBody);

  // Flared sculpted front & rear fenders for wide exotic stance
  const fenderGeo = new RoundedBoxGeometry(2.14, 0.36, 1.25, 3, 0.14);
  [-1.38, 1.44].forEach((fz) => {
    const f = new THREE.Mesh(fenderGeo, paintMat);
    f.position.set(0, 0.56, fz);
    f.scale.set(1, 1, 0.94);
    f.castShadow = true;
    chassis.add(f);
  });

  // Racing center stripe along hood & roof
  const hoodStripe = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.03, 1.65), accentMat);
  hoodStripe.position.set(0, 0.94, 1.32);
  hoodStripe.rotation.x = 0.08;
  chassis.add(hoodStripe);

  // 2. Sculpted Fastback Glass Canopy (ExtrudeGeometry)
  const cabShape = new THREE.Shape();
  cabShape.moveTo(-1.35, 0.0);
  cabShape.lineTo(0.88, 0.0);
  cabShape.quadraticCurveTo(0.45, 0.48, -0.05, 0.52); // raked windshield
  cabShape.lineTo(-0.52, 0.51); // roof crown
  cabShape.quadraticCurveTo(-1.05, 0.42, -1.35, 0.0); // fastback rear glass
  const cabGeo = new THREE.ExtrudeGeometry(cabShape, {
    depth: 1.42,
    bevelEnabled: true,
    bevelThickness: 0.09,
    bevelSize: 0.06,
    bevelSegments: 3,
  });
  cabGeo.center();
  cabGeo.rotateY(-Math.PI / 2);
  const canopy = new THREE.Mesh(cabGeo, glassMat);
  canopy.position.set(0, 1.18, -0.22);
  canopy.castShadow = true;
  chassis.add(canopy);

  // Painted roof cap panel & A-pillars for authentic exotic car look
  const roofCap = new THREE.Mesh(new THREE.BoxGeometry(1.36, 0.06, 0.72), carbonMat);
  roofCap.position.set(0, 1.43, -0.22);
  chassis.add(roofCap);

  // 3. Detailed Interior: Dashboard, Dual Bucket Seats, Steering Wheel & Seated Driver
  const dash = new THREE.Mesh(new THREE.BoxGeometry(1.42, 0.24, 0.42), carbonMat);
  dash.position.set(0, 0.98, 0.42);
  chassis.add(dash);

  [-0.36, 0.36].forEach((sx) => {
    const seat = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.46, 0.16), new THREE.MeshStandardMaterial({ color: 0x222834, roughness: 0.7 }));
    seat.position.set(sx, 1.04, -0.45);
    seat.rotation.x = -0.22;
    chassis.add(seat);
  });

  const steeringWheel = new THREE.Mesh(new THREE.TorusGeometry(0.14, 0.025, 8, 16), accentMat);
  steeringWheel.position.set(0.36, 1.08, 0.22);
  steeringWheel.rotation.x = 0.45;
  chassis.add(steeringWheel);

  const seatedDriver = new THREE.Group();
  seatedDriver.position.set(0.36, 0.94, -0.22);
  const drvTorso = new THREE.Mesh(new THREE.BoxGeometry(0.38, 0.38, 0.24), new THREE.MeshStandardMaterial({ color: 0x161b24, roughness: 0.5 }));
  drvTorso.position.y = 0.08;
  seatedDriver.add(drvTorso);
  const drvHead = new THREE.Mesh(new THREE.SphereGeometry(0.145, 14, 14), new THREE.MeshStandardMaterial({ color: 0xdca580, roughness: 0.55 }));
  drvHead.position.y = 0.38;
  seatedDriver.add(drvHead);
  const drvShades = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.06, 0.06), new THREE.MeshStandardMaterial({ color: 0xff7b72, metalness: 0.8, roughness: 0.15 }));
  drvShades.position.set(0, 0.40, 0.11);
  seatedDriver.add(drvShades);
  const driverArms = new THREE.Group();
  driverArms.position.set(0, 0.16, 0.14);
  [-0.18, 0.18].forEach((ax) => {
    const arm = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.08, 0.34), new THREE.MeshStandardMaterial({ color: 0x161b24 }));
    arm.position.set(ax, 0, 0.15);
    driverArms.add(arm);
  });
  seatedDriver.add(driverArms);
  chassis.add(seatedDriver);

  const wiperL = new THREE.Mesh(new THREE.BoxGeometry(0.55, 0.025, 0.03), carbonMat);
  wiperL.position.set(-0.32, 0.94, 0.66);
  chassis.add(wiperL);
  const wiperR = new THREE.Mesh(new THREE.BoxGeometry(0.55, 0.025, 0.03), carbonMat);
  wiperR.position.set(0.32, 0.94, 0.66);
  chassis.add(wiperR);

  // 4. Aero Kit: Carbon Front Splitter, Side Skirts, Rear Diffuser, GT Wing, Wing Mirrors, Quad Exhaust
  const frontSplitter = new THREE.Mesh(new THREE.BoxGeometry(2.12, 0.08, 0.38), carbonMat);
  frontSplitter.position.set(0, 0.28, 2.22);
  chassis.add(frontSplitter);

  const rearDiffuser = new THREE.Mesh(new THREE.BoxGeometry(2.02, 0.22, 0.26), carbonMat);
  rearDiffuser.position.set(0, 0.34, -2.26);
  chassis.add(rearDiffuser);

  const leftSkirt = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.10, 2.25), carbonMat);
  leftSkirt.position.set(-1.03, 0.30, 0.04);
  chassis.add(leftSkirt);

  const rightSkirt = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.10, 2.25), carbonMat);
  rightSkirt.position.set(1.03, 0.30, 0.04);
  chassis.add(rightSkirt);

  // Sculpted twin-pylon GT Wing
  const wingParts = [];
  [-0.54, 0.54].forEach((px) => {
    const pylon = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.34, 0.26), carbonMat);
    pylon.position.set(px, 1.18, -2.02);
    pylon.rotation.x = -0.25;
    chassis.add(pylon);
    wingParts.push(pylon);
  });
  const wingBlade = new THREE.Mesh(new THREE.BoxGeometry(2.08, 0.06, 0.38), carbonMat);
  wingBlade.position.set(0, 1.35, -2.08);
  wingBlade.rotation.x = 0.18;
  wingBlade.castShadow = true;
  chassis.add(wingBlade);
  wingParts.push(wingBlade);
  [-1.04, 1.04].forEach((ex) => {
    const endplate = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.22, 0.44), accentMat);
    endplate.position.set(ex, 1.35, -2.08);
    chassis.add(endplate);
    wingParts.push(endplate);
  });

  // Side aerodynamic wing mirrors
  [-1.02, 1.02].forEach((mx) => {
    const mirror = new THREE.Mesh(new RoundedBoxGeometry(0.24, 0.10, 0.18, 3, 0.045), paintMat);
    mirror.position.set(mx, 1.02, 0.52);
    chassis.add(mirror);
  });

  // Quad chrome exhaust tips
  [-0.58, -0.42, 0.42, 0.58].forEach((ex) => {
    const tip = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.055, 0.18, 12), chromeMat);
    tip.rotation.x = Math.PI / 2;
    tip.position.set(ex, 0.36, -2.35);
    chassis.add(tip);
  });

  // Razor-sharp LED DRL Headlight Blades & Infinity Tail Lightbar
  [-0.72, 0.72].forEach((hx) => {
    const blade = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.09, 0.10), headMat);
    blade.position.set(hx, 0.62, 2.26);
    blade.rotation.z = hx > 0 ? 0.12 : -0.12;
    chassis.add(blade);
  });
  const tailBar = new THREE.Mesh(new THREE.BoxGeometry(1.94, 0.09, 0.08), tailMat);
  tailBar.position.set(0, 0.80, -2.26);
  chassis.add(tailBar);

  // Dark front air intake grille
  const grille = new THREE.Mesh(new THREE.BoxGeometry(1.42, 0.22, 0.08), carbonMat);
  grille.position.set(0, 0.44, 2.27);
  chassis.add(grille);

  // 5. Detailed 5-Spoke Alloy Wheels + Low-Profile Tires + Glowing Brake Calipers
  const wheelGroups = [];
  const wheelSpins = [];
  const tireMat = new THREE.MeshStandardMaterial({ color: 0x111419, roughness: 0.82 });
  const rimMat = new THREE.MeshStandardMaterial({ color: 0xdbe4f0, metalness: 0.92, roughness: 0.14 });
  const caliperMat = new THREE.MeshStandardMaterial({ color: 0xff3b5c, roughness: 0.35, metalness: 0.4 });
  const discMat = new THREE.MeshStandardMaterial({ color: 0x8a94a2, metalness: 0.85, roughness: 0.3 });

  [
    [-1.0, 1.48], [1.0, 1.48], [-1.02, -1.42], [1.02, -1.42],
  ].forEach(([wx, wz]) => {
    const wg = new THREE.Group();
    wg.position.set(wx, 0.40, wz);

    // Fixed brake caliper tucked inside rim
    const caliper = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.18, 0.12), caliperMat);
    caliper.position.set(wx > 0 ? 0.08 : -0.08, 0.10, -0.14);
    wg.add(caliper);

    const spin = new THREE.Group();
    const tire = new THREE.Mesh(new THREE.CylinderGeometry(0.40, 0.40, 0.32, 24), tireMat);
    tire.rotation.z = Math.PI / 2;
    tire.castShadow = true;
    spin.add(tire);

    const disc = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.24, 0.22, 18), discMat);
    disc.rotation.z = Math.PI / 2;
    spin.add(disc);

    const rimBarrel = new THREE.Mesh(new THREE.TorusGeometry(0.27, 0.032, 8, 20), rimMat);
    rimBarrel.rotation.y = Math.PI / 2;
    rimBarrel.position.x = wx > 0 ? 0.155 : -0.155;
    spin.add(rimBarrel);

    // 5 crisp metallic spokes
    for (let s = 0; s < 5; s++) {
      const ang = (s / 5) * Math.PI * 2;
      const spoke = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.26, 0.055), rimMat);
      spoke.position.set(wx > 0 ? 0.155 : -0.155, Math.cos(ang) * 0.13, Math.sin(ang) * 0.13);
      spoke.rotation.x = ang;
      spin.add(spoke);
    }

    wg.add(spin);
    root.add(wg);
    wheelGroups.push(wg);
    wheelSpins.push(spin);
  });

  addVehicleDetails(chassis, { type: 'gt', len: 4.5, w: 2.1, h: 0.66, cabL: 2.2 }, paintMat);
  return {
    root, chassis, wheelGroups, wheelSpins, paintMat, rimMat, wingParts,
    frontSplitter, rearDiffuser, leftSkirt, rightSkirt,
    headMat, tailMat, headGlowMat, seatedDriver, steeringWheel,
    driverArms, wiperL, wiperR,
  };
}

function makeSoftShadowTexture() {
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 128;
  const ctx = c.getContext('2d');
  const g = ctx.createRadialGradient(64, 64, 18, 64, 64, 62);
  g.addColorStop(0, 'rgba(0,0,0,0.9)');
  g.addColorStop(0.6, 'rgba(0,0,0,0.45)');
  g.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 128, 128);
  return new THREE.CanvasTexture(c);
}

function makeHeadlightGlowTexture() {
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 128;
  const ctx = c.getContext('2d');
  const g = ctx.createLinearGradient(0, 128, 0, 0);
  g.addColorStop(0, 'rgba(255,244,210,0.95)');
  g.addColorStop(0.55, 'rgba(255,232,188,0.28)');
  g.addColorStop(1, 'rgba(255,232,188,0)');
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.moveTo(22, 128);
  ctx.lineTo(106, 128);
  ctx.lineTo(126, 0);
  ctx.lineTo(2, 0);
  ctx.closePath();
  ctx.fill();
  return new THREE.CanvasTexture(c);
}
