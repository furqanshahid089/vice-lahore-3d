import * as THREE from 'three';
import { ROAD_LAYOUT } from './world.js';
import { createAlloyMap, createContactMaterial } from './visual-surfaces.js';

/**
 * Spline-Based Road & Intersection Traffic Manager
 * - Directed multi-lane coastal road graph (Ocean Blvd + East Blvd + connecting avenues)
 * - Right-of-way intersection reservations & live traffic signal compliance
 * - Priority lane changes around slower cars or stopped player vehicles
 * - Dynamic brake lights & headlights responding to weather wetness
 */
export function createTrafficManager(scene, world) {
  const lanes = buildLanePaths();
  const cars = [];
  const palette = [0xff4d6d, 0x00c9b7, 0xff9f1c, 0x4ea8de, 0xffd166, 0x8338ec, 0xef476f, 0x06d6a0];
  const bodyTypes = [
    { type: 'muscle', len: 4.4, w: 1.94, h: 0.72, cabH: 0.54, cabL: 2.0 },
    { type: 'sedan', len: 4.6, w: 1.96, h: 0.78, cabH: 0.62, cabL: 2.5 },
    { type: 'suv', len: 4.9, w: 2.08, h: 0.96, cabH: 0.74, cabL: 3.1 },
    { type: 'rickshaw', len: 2.6, w: 1.38, h: 0.76, cabH: 0.98, cabL: 1.85 },
    { type: 'bus', len: 9.2, w: 2.4, h: 2.5, cabH: 0, cabL: 0 },
  ];

  // Spawn 14 diverse AI vehicles including Lahore Auto-Rickshaws
  const spawnCount = 14;
  for (let i = 0; i < spawnCount; i++) {
    const laneIdx = i % lanes.length;
    const lane = lanes[laneIdx];
    const progress = ((i * 0.21) + 0.05) % 0.96;
    const spec = bodyTypes[i % bodyTypes.length];
    const color = spec.type === 'rickshaw' ? 0x16a34a : palette[i % palette.length];
    const mesh = buildTrafficCarMesh(color, spec);
    scene.add(mesh.group);

    cars.push({
      id: `ai_${i}`,
      type: spec.type,
      laneIdx,
      progress, // 0..1 along closed CatmullRom spline
      laneOffset: 0, // smoothed lateral offset during lane changes
      targetLaneOffset: 0,
      speed: 7 + (i % 3) * 2.2,
      maxSpeed: lane.speedLimit + (i % 2) * 1.8 - 0.8,
      braking: false,
      yielding: false,
      cooldownChange: 2 + Math.random() * 4,
      mesh,
      pos: new THREE.Vector3(),
      heading: 0,
      halfLen: spec.len / 2,
      halfW: spec.w / 2,
      bumpVel: new THREE.Vector3(),
    });
  }

  function update(dt, playerPos, playerVehiclePos, playerSpeed = 0, frustum = null) {
    const wetBoost = world.wetness > 0.45 ? 1.4 : 0.4;

    // Release expired intersection reservations
    world.trafficSignals.forEach((sig) => {
      if (sig.reservedBy) {
        const owner = cars.find((c) => c.id === sig.reservedBy);
        if (!owner || Math.hypot(owner.pos.x - sig.x, owner.pos.z - sig.z) > 22) {
          sig.reservedBy = null;
        }
      }
    });

    for (let i = 0; i < cars.length; i++) {
      const car = cars[i];
      const lane = lanes[car.laneIdx];
      const pt = lane.curve.getPointAt(car.progress);
      const tan = lane.curve.getTangentAt(car.progress);
      const right = new THREE.Vector3(-tan.z, 0, tan.x).normalize();

      car.cooldownChange = Math.max(0, car.cooldownChange - dt);
      let desiredSpeed = car.maxSpeed;
      car.braking = false;
      car.yielding = false;

      // 1. Check headway to lead AI cars
      let blockedAhead = false;
      for (let j = 0; j < cars.length; j++) {
        if (i === j) continue;
        const other = cars[j];
        const dx = other.pos.x - car.pos.x;
        const dz = other.pos.z - car.pos.z;
        const forwardDist = dx * tan.x + dz * tan.z;
        const lateralDist = Math.abs(dx * right.x + dz * right.z);
        const extraLength = Math.max(0, car.halfLen - 2.3) + Math.max(0, other.halfLen - 2.3);
        if (forwardDist > 0 && forwardDist < 13 + extraLength && lateralDist < 2.2) {
          if (forwardDist < 7.2 + extraLength) {
            desiredSpeed = 0;
            car.braking = true;
            blockedAhead = true;
          } else {
            desiredSpeed = Math.min(desiredSpeed, other.speed * 0.85);
            car.braking = true;
            blockedAhead = true;
          }
        }
      }

      // 2. Yield to player / player vehicle if directly in front
      [playerPos, playerVehiclePos].forEach((obs) => {
        if (!obs) return;
        const dx = obs.x - car.pos.x;
        const dz = obs.z - car.pos.z;
        const fwd = dx * tan.x + dz * tan.z;
        const lat = Math.abs(dx * right.x + dz * right.z);
        if (fwd > 0 && fwd < 12 && lat < 2.45) {
          desiredSpeed = Math.min(desiredSpeed, fwd < 6.5 ? 0 : 2.5);
          car.braking = true;
          blockedAhead = true;
        }
      });

      // 3. Priority lane change if blocked — also check player vehicle position
      if (blockedAhead && car.cooldownChange <= 0 && lane.altOffset !== 0) {
        const nextOffset = car.targetLaneOffset === 0 ? lane.altOffset : 0;
        const candX = pt.x + right.x * nextOffset;
        const candZ = pt.z + right.z * nextOffset;
        // Check clearance vs all AI cars AND player vehicle
        const clearAI = cars.every((o) => {
          if (o === car) return true;
          return Math.hypot(o.pos.x - candX, o.pos.z - candZ) > 6.5;
        });
        const clearPlayer = !playerVehiclePos || Math.hypot(playerVehiclePos.x - candX, playerVehiclePos.z - candZ) > 7.0;
        if (clearAI && clearPlayer) {
          car.targetLaneOffset = nextOffset;
          car.cooldownChange = 5.5;
        }
      }

      // 4. Right-of-way intersection & traffic signal compliance
      const isNS = Math.abs(tan.z) > Math.abs(tan.x);
      for (const sig of world.trafficSignals) {
        const dx = sig.x - car.pos.x;
        const dz = sig.z - car.pos.z;
        const fwd = dx * tan.x + dz * tan.z;
        const lat = Math.abs(dx * right.x + dz * right.z);
        if (fwd > 6.5 && fwd < 15.5 && lat < 11.5) {
          const greenForMe = isNS ? sig.phase === 0 : sig.phase === 2;
          const reservedByOther = sig.reservedBy && sig.reservedBy !== car.id;
          if (!greenForMe || reservedByOther) {
            desiredSpeed = 0;
            car.braking = true;
            car.yielding = true;
          } else if (!sig.reservedBy) {
            sig.reservedBy = car.id;
          }
        }
      }

      // Smooth acceleration / braking curve
      const accel = desiredSpeed > car.speed ? 5.2 : 12.0;
      car.speed = THREE.MathUtils.lerp(car.speed, desiredSpeed, Math.min(1, (accel * dt) / Math.max(2, car.maxSpeed)));
      car.progress = (car.progress + (car.speed * dt) / lane.length) % 1;
      car.laneOffset = THREE.MathUtils.lerp(car.laneOffset, car.targetLaneOffset, Math.min(1, dt * 2.4));

      // Apply residual bump impulse decay
      car.bumpVel.multiplyScalar(Math.exp(-5 * dt));

      const nextPt = lane.curve.getPointAt(car.progress);
      const nextTan = lane.curve.getTangentAt(car.progress);
      const nextRight = new THREE.Vector3(-nextTan.z, 0, nextTan.x).normalize();

      car.pos.set(
        nextPt.x + nextRight.x * car.laneOffset + car.bumpVel.x,
        0,
        nextPt.z + nextRight.z * car.laneOffset + car.bumpVel.z
      );
      const surf = world.getSurfaceAt(car.pos.x, car.pos.z, car.pos.y);
      car.pos.y = surf.y;
      car.heading = Math.atan2(nextTan.x, nextTan.z);

      // Update mesh transform & lights (frustum-culled for wheel/emissive updates!)
      car.mesh.group.position.copy(car.pos);
      car.mesh.group.rotation.y = car.heading;
      if (!frustum || frustum.containsPoint(car.pos)) {
        car.mesh.brakeMat.emissiveIntensity = car.braking ? 2.8 : 0.65;
        car.mesh.headMat.emissiveIntensity = wetBoost;

        const wheelSpin = car.speed * dt * 2.6;
        car.mesh.wheels.forEach((w) => {
          w.rotation.x += wheelSpin;
        });
      }
    }
  }

  function applyBump(car, impulseX, impulseZ) {
    car.bumpVel.x += impulseX;
    car.bumpVel.z += impulseZ;
    car.speed *= 0.45;
  }

  return { cars, update, applyBump };
}

function buildLanePaths() {
  const { eastBlvdX: ex, aveNorthZ: azN, aveSouthZ: azS } = ROAD_LAYOUT;

  // Lane 0: Wide Main Blvd Northbound outer -> Sunset Ave -> Wide M.M. Alam Rd Southbound -> South Ave loop
  const outerLoop = new THREE.CatmullRomCurve3(
    [
      new THREE.Vector3(10.0, 0, azS - 6),
      new THREE.Vector3(10.0, 0, 0),
      new THREE.Vector3(10.0, 0, azN + 8),
      new THREE.Vector3(24, 0, azN - 6.0),
      new THREE.Vector3(ex - 8, 0, azN - 6.0),
      new THREE.Vector3(ex + 6.0, 0, azN + 12),
      new THREE.Vector3(ex + 6.0, 0, 0),
      new THREE.Vector3(ex + 6.0, 0, azS - 10),
      new THREE.Vector3(ex - 8, 0, azS + 6.0),
      new THREE.Vector3(24, 0, azS + 6.0),
    ],
    true,
    'catmullrom',
    0.15
  );

  // Lane 1: Wide Main Blvd Southbound (counter-flow loop through M.M. Alam Rd Northbound)
  const innerLoop = new THREE.CatmullRomCurve3(
    [
      new THREE.Vector3(-10.0, 0, azN + 8),
      new THREE.Vector3(-10.0, 0, 0),
      new THREE.Vector3(-10.0, 0, azS - 8),
      new THREE.Vector3(22, 0, azS - 6.0),
      new THREE.Vector3(ex - 12, 0, azS - 6.0),
      new THREE.Vector3(ex - 6.0, 0, azS - 14),
      new THREE.Vector3(ex - 6.0, 0, 0),
      new THREE.Vector3(ex - 6.0, 0, azN + 14),
      new THREE.Vector3(ex - 14, 0, azN + 6.0),
      new THREE.Vector3(22, 0, azN + 6.0),
    ],
    true,
    'catmullrom',
    0.15
  );

  // Lane 2: Northbound inner lane on wide Main Blvd Gulberg — stays on east side, no median crossing
  const blvdCruise = new THREE.CatmullRomCurve3(
    [
      new THREE.Vector3(5.5, 0, azS + 2),
      new THREE.Vector3(5.5, 0, 0),
      new THREE.Vector3(5.5, 0, azN - 2),
      new THREE.Vector3(2.0, 0, azN - 10),
      new THREE.Vector3(-5.5, 0, azN - 2),
      new THREE.Vector3(-5.5, 0, 0),
      new THREE.Vector3(-5.5, 0, azS + 2),
      new THREE.Vector3(-2.0, 0, azS + 10),
    ],
    true,
    'catmullrom',
    0.22
  );

  return [
    { curve: outerLoop, length: outerLoop.getLength(), speedLimit: 13.0, altOffset: -5.2 },
    { curve: innerLoop, length: innerLoop.getLength(), speedLimit: 12.0, altOffset: 5.2 },
    { curve: blvdCruise, length: blvdCruise.getLength(), speedLimit: 15.5, altOffset: 5.2 },
  ];
}

export function buildTrafficCarMesh(color, spec) {
  const group = new THREE.Group();
  if (spec.type === 'bus') {
    const paint = new THREE.MeshStandardMaterial({ color: 0x258b75, roughness: 0.4, metalness: 0.25 });
    const trim = new THREE.MeshStandardMaterial({ color: 0xf3bf55, roughness: 0.55 });
    const glass = new THREE.MeshStandardMaterial({ color: 0x183444, roughness: 0.2, metalness: 0.45 });
    const rubber = new THREE.MeshStandardMaterial({ color: 0x16191d, roughness: 0.9 });
    const headMat = new THREE.MeshStandardMaterial({ color: 0xffe9b5, emissive: 0xffd99c, emissiveIntensity: 1.5 });
    const brakeMat = new THREE.MeshStandardMaterial({ color: 0xff3b47, emissive: 0xff2235, emissiveIntensity: 1 });
    function box(w, h, d, x, y, z, material) {
      const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), material);
      mesh.position.set(x, y, z);
      group.add(mesh);
      return mesh;
    }
    box(2.4, 2.45, 9.2, 0, 1.65, 0, paint).castShadow = true;
    box(2.44, 0.16, 9.1, 0, 1.28, 0, trim);
    box(2.12, 0.9, 0.05, 0, 2.24, 4.62, glass);
    for (const x of [-1.21, 1.21]) {
      for (let z = -3.7; z < 3.8; z += 1.25) box(0.04, 0.86, 1.08, x, 2.22, z, glass);
      box(0.05, 0.15, 1.3, x * 0.7, 0.94, 4.62, headMat);
    }
    box(1.8, 0.12, 0.06, 0, 0.9, -4.62, brakeMat);
    const wheelGeo = new THREE.CylinderGeometry(0.43, 0.43, 0.25, 14);
    wheelGeo.rotateZ(Math.PI / 2);
    const wheels = [];
    for (const x of [-1.15, 1.15]) for (const z of [-2.9, 2.9]) {
      const wheel = new THREE.Mesh(wheelGeo, rubber);
      wheel.position.set(x, 0.43, z);
      group.add(wheel); wheels.push(wheel);
    }
    return { group, wheels, headMat, brakeMat, paintMat: paint };
  }
  if (spec.type === 'rickshaw') {
    const greenMat = new THREE.MeshPhysicalMaterial({ color: 0x16a34a, roughness: 0.25, metalness: 0.4, clearcoat: 0.8 });
    const yellowMat = new THREE.MeshStandardMaterial({ color: 0xfacc15, roughness: 0.35 });
    const canopyMat = new THREE.MeshStandardMaterial({ color: 0x181c22, roughness: 0.85 });
    const tireMat = new THREE.MeshStandardMaterial({ color: 0x111418, roughness: 0.85 });
    const headMat = new THREE.MeshStandardMaterial({ color: 0xfff8e6, emissive: 0xffd99c, emissiveIntensity: 1.6 });
    const brakeMat = new THREE.MeshStandardMaterial({ color: 0xff3b47, emissive: 0xff2235, emissiveIntensity: 1.2 });

    const base = new THREE.Mesh(new THREE.BoxGeometry(1.32, 0.56, 2.35), greenMat);
    base.position.y = 0.52;
    base.castShadow = true;
    group.add(base);
    const nose = new THREE.Mesh(new THREE.BoxGeometry(1.12, 0.62, 0.65), yellowMat);
    nose.position.set(0, 0.62, 1.05);
    group.add(nose);
    const canopy = new THREE.Mesh(new THREE.BoxGeometry(1.30, 0.88, 1.85), canopyMat);
    canopy.position.set(0, 1.24, -0.18);
    canopy.castShadow = true;
    group.add(canopy);
    const hl = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.11, 0.08, 10), headMat);
    hl.rotation.x = Math.PI / 2;
    hl.position.set(0, 0.68, 1.38);
    group.add(hl);
    const tl = new THREE.Mesh(new THREE.BoxGeometry(0.95, 0.08, 0.06), brakeMat);
    tl.position.set(0, 0.62, -1.18);
    group.add(tl);

    const wGeo = new THREE.CylinderGeometry(0.26, 0.26, 0.18, 12);
    wGeo.rotateZ(Math.PI / 2);
    const wheels = [];
    [[0, 0.95], [-0.66, -0.78], [0.66, -0.78]].forEach(([wx, wz]) => {
      const w = new THREE.Mesh(wGeo, tireMat);
      w.position.set(wx, 0.26, wz);
      group.add(w);
      wheels.push(w);
    });
    return { group, wheels, headMat, brakeMat, paintMat: greenMat };
  }

  const paintMat = new THREE.MeshPhysicalMaterial({
    color,
    roughness: 0.16,
    metalness: 0.68,
    clearcoat: 1.0,
    clearcoatRoughness: 0.06,
    envMapIntensity: 1.4,
  });
  const glassMat = new THREE.MeshPhysicalMaterial({
    color: 0x101c28,
    roughness: 0.05,
    metalness: 0.25,
    clearcoat: 1.0,
    envMapIntensity: 1.8,
  });
  const trimMat = new THREE.MeshStandardMaterial({ color: 0x161a22, roughness: 0.55, metalness: 0.4 });
  const tireMat = new THREE.MeshStandardMaterial({ color: 0x12151a, roughness: 0.85 });
  const rimMat = new THREE.MeshStandardMaterial({ map: createAlloyMap(), color: 0xd0d8e4, metalness: 0.78, roughness: 0.24 });
  const headMat = new THREE.MeshStandardMaterial({ color: 0xfff8e6, emissive: 0xffd99c, emissiveIntensity: 1.5 });
  const brakeMat = new THREE.MeshStandardMaterial({ color: 0xff3b47, emissive: 0xff2235, emissiveIntensity: 1.3 });

  // Sculpted extruded chassis profile
  const halfL = spec.len / 2;
  const s = new THREE.Shape();
  s.moveTo(-halfL, 0.26);
  s.lineTo(halfL, 0.26);
  s.quadraticCurveTo(halfL + 0.14, 0.46, halfL - 0.05, spec.h);
  s.lineTo(-halfL + 0.05, spec.h + 0.06);
  s.closePath();
  const bodyGeo = new THREE.ExtrudeGeometry(s, {
    depth: spec.w - 0.2,
    bevelEnabled: true,
    bevelThickness: 0.12,
    bevelSize: 0.07,
    bevelSegments: 3,
  });
  bodyGeo.center();
  bodyGeo.rotateY(-Math.PI / 2);
  const body = new THREE.Mesh(bodyGeo, paintMat);
  body.position.y = 0.36 + spec.h / 2;
  body.castShadow = true;
  body.receiveShadow = true;
  group.add(body);

  // Sleek beveled greenhouse canopy
  const chL = spec.cabL / 2;
  const cs = new THREE.Shape();
  cs.moveTo(-chL, 0);
  cs.lineTo(chL, 0);
  cs.quadraticCurveTo(chL - 0.28, spec.cabH, chL - 0.65, spec.cabH);
  cs.lineTo(-chL + 0.48, spec.cabH);
  cs.quadraticCurveTo(-chL + 0.15, spec.cabH * 0.85, -chL, 0);
  const cabGeo = new THREE.ExtrudeGeometry(cs, {
    depth: spec.w * 0.72,
    bevelEnabled: true,
    bevelThickness: 0.08,
    bevelSize: 0.05,
    bevelSegments: 2,
  });
  cabGeo.center();
  cabGeo.rotateY(-Math.PI / 2);
  const cabin = new THREE.Mesh(cabGeo, glassMat);
  cabin.position.set(0, 0.38 + spec.h + spec.cabH / 2 - 0.06, -0.14);
  cabin.castShadow = true;
  group.add(cabin);

  // Window pillars, door mirrors and handles make the silhouette readable at street level.
  const pillarGeo = new THREE.BoxGeometry(0.055, spec.cabH * 0.83, 0.09);
  const mirrorGeo = new THREE.BoxGeometry(0.19, 0.11, 0.22);
  const handleGeo = new THREE.BoxGeometry(0.045, 0.045, 0.22);
  for (const side of [-1, 1]) {
    const pillar = new THREE.Mesh(pillarGeo, trimMat);
    pillar.position.set(side * spec.w * 0.36, 0.38 + spec.h + spec.cabH * 0.43, -0.18);
    group.add(pillar);
    const mirror = new THREE.Mesh(mirrorGeo, paintMat);
    mirror.position.set(side * spec.w * 0.53, 0.38 + spec.h + 0.09, spec.cabL * 0.28 - 0.14);
    group.add(mirror);
    const handle = new THREE.Mesh(handleGeo, rimMat);
    handle.position.set(side * spec.w * 0.51, 0.36 + spec.h - 0.08, -0.37);
    group.add(handle);
  }

  // Dark grille + LED lightbar blades
  const grille = new THREE.Mesh(new THREE.BoxGeometry(spec.w * 0.6, 0.2, 0.08), trimMat);
  grille.position.set(0, 0.56, halfL + 0.12);
  group.add(grille);

  [-spec.w * 0.35, spec.w * 0.35].forEach((lx) => {
    const hl = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.10, 0.08), headMat);
    hl.position.set(lx, 0.74, halfL + 0.12);
    group.add(hl);
  });
  const tailBar = new THREE.Mesh(new THREE.BoxGeometry(spec.w * 0.86, 0.10, 0.08), brakeMat);
  tailBar.position.set(0, 0.78, -halfL - 0.10);
  group.add(tailBar);

  // Grounded contact shadow beneath AI car
  const shadow = new THREE.Mesh(
    new THREE.PlaneGeometry(spec.w + 0.5, spec.len + 0.5),
    createContactMaterial()
  );
  shadow.rotation.x = -Math.PI / 2;
  shadow.position.y = 0.025;
  group.add(shadow);

  // Metallic alloy wheels
  const wheelGeo = new THREE.CylinderGeometry(0.35, 0.35, 0.26, 18);
  wheelGeo.rotateZ(Math.PI / 2);
  const rimGeo = new THREE.CylinderGeometry(0.21, 0.21, 0.28, 12);
  rimGeo.rotateZ(Math.PI / 2);
  const wheels = [];
  const wz = spec.len * 0.31;
  const wx = spec.w * 0.49;
  [[-wx, wz], [wx, wz], [-wx, -wz], [wx, -wz]].forEach(([x, z]) => {
    const w = new THREE.Mesh(wheelGeo, tireMat);
    w.position.set(x, 0.35, z);
    w.add(new THREE.Mesh(rimGeo, rimMat));
    group.add(w);
    wheels.push(w);
  });

  return { group, wheels, headMat, brakeMat, paintMat, rimMat };
}
