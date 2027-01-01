import * as THREE from 'three';
import { WORLD_BOUNDS } from './world.js';

/**
 * Pedestrian System v2
 * - 20 NPCs with walk/flee/panic/fight/dead states
 * - Fight back when shot at close range (< 8m)
 * - Per-ped health bar in world space
 * - Gang members (red shirts) — always hostile at Heat 3+
 * - Civilians flee at threat
 */
export function createPedestrianSystem(scene, world) {
  const peds = [];
  const bounds = world.bounds || WORLD_BOUNDS;

  const spawnPoints = [
    // West promenade
    { x: -22, z: -60, type: 'civilian' }, { x: -22, z: -30, type: 'civilian' },
    { x: -22, z: 10,  type: 'civilian' }, { x: -22, z: 40, type: 'civilian' },
    { x: -22, z: 70,  type: 'civilian' },
    // East sidewalk
    { x: 21, z: -50, type: 'civilian' }, { x: 21, z: -20, type: 'civilian' },
    { x: 21, z: 15,  type: 'civilian' }, { x: 21, z: 45,  type: 'civilian' },
    { x: 21, z: 80,  type: 'civilian' },
    // Liberty Chowk
    { x: -8, z: -90, type: 'civilian' }, { x: 8, z: -90, type: 'civilian' },
    { x: -5, z: -78, type: 'civilian' }, { x: 5, z: -78,  type: 'civilian' },
    // Near Stadium — gang members
    { x: -35, z: 50, type: 'gang' }, { x: -30, z: 35, type: 'gang' },
    { x: -50, z: 48, type: 'gang' }, { x: -40, z: 60, type: 'gang' },
    // Mid boulevard
    { x: 19, z: -60, type: 'civilian' }, { x: -21, z: 60, type: 'civilian' },
  ];

  if (world.isCity) {
    const origin = world.waypoints[0];
    spawnPoints.splice(0, spawnPoints.length, ...Array.from({ length: 20 }, (_, i) => {
      const p = world.map.nearest({ x: origin.x + Math.cos(i * 2.4) * (15 + i * 4),
        z: origin.z + Math.sin(i * 2.4) * (15 + i * 4) }, true);
      if (!p) return { ...origin, type: 'civilian' };
      const dx = p.segment.b.x - p.segment.a.x, dz = p.segment.b.z - p.segment.a.z;
      const length = Math.hypot(dx, dz), offset = p.segment.width / 2 + 1;
      return { x: p.x + dz / length * offset, z: p.z - dx / length * offset, type: 'civilian' };
    }));
  }
  const skinTones   = [0xdca580, 0xc68642, 0xe8b89a, 0xa0714f, 0xf1c27d];
  const shirtCiv    = [0x2ec4b6, 0x4ea8de, 0xffb703, 0x9b5de5, 0x06d6a0, 0xff9f1c, 0xffffff];
  const shirtGang   = [0xcc2222, 0xaa1a1a, 0xdd3333];
  const pantsColors = [0x283240, 0x4a3728, 0x1a2238, 0x2d3f2f, 0x3c2a1e];

  // World-space health bars (Canvas-based sprites)
  const barCanvas = document.createElement('canvas');
  barCanvas.width = 64; barCanvas.height = 8;
  const barCtx = barCanvas.getContext('2d');

  function makeHealthBarSprite() {
    const tex = new THREE.CanvasTexture(barCanvas);
    const mat = new THREE.SpriteMaterial({ map: tex, transparent: true, depthTest: false });
    const sprite = new THREE.Sprite(mat);
    sprite.scale.set(0.8, 0.12, 1);
    sprite.visible = false;
    scene.add(sprite);
    return { sprite, mat };
  }

  spawnPoints.forEach((sp, i) => {
    const isGang = sp.type === 'gang';
    const shirts = isGang ? shirtGang : shirtCiv;
    const rig = buildPedMesh(
      skinTones[i % skinTones.length],
      shirts[i % shirts.length],
      pantsColors[i % pantsColors.length]
    );
    scene.add(rig.root);

    const hpBar = makeHealthBarSprite();

    peds.push({
      mesh: rig,
      pos: new THREE.Vector3(sp.x, 0, sp.z),
      heading: Math.random() * Math.PI * 2,
      speed: 0.9 + Math.random() * 0.6,
      state: 'walk',   // 'walk'|'idle'|'flee'|'panic'|'fight'|'dead'
      type: sp.type,   // 'civilian' | 'gang'
      health: isGang ? 80 : 60,
      maxHealth: isGang ? 80 : 60,
      idleTimer: Math.random() * 3,
      animPhase: Math.random() * Math.PI * 2,
      waypointZ: sp.z,
      waypointDir: Math.random() > 0.5 ? 1 : -1,
      panicTimer: 0,
      attackTimer: 0,
      attackCooldown: isGang ? 1.2 : 2.5,
      hpBar,
      hpBarVisible: false,
      hpBarTimer: 0,
    });
  });

  // ─────────────────────────────────────────────────────────
  function drawHealthBar(bar, hp, maxHp) {
    const ctx = barCanvas;
    barCtx.clearRect(0, 0, 64, 8);
    barCtx.fillStyle = 'rgba(0,0,0,0.7)';
    barCtx.fillRect(0, 0, 64, 8);
    const pct = hp / maxHp;
    barCtx.fillStyle = pct > 0.5 ? '#00E5C3' : pct > 0.25 ? '#FFD166' : '#FF5E57';
    barCtx.fillRect(1, 1, Math.max(0, (64 - 2) * pct), 6);
    bar.mat.map.needsUpdate = true;
  }

  function applyDamage(ped, dmg, sourcePos) {
    if (ped.state === 'dead') return;
    ped.health = Math.max(0, ped.health - dmg);
    ped.hpBarTimer = 3.5;
    if (ped.health <= 0) {
      ped.state = 'dead';
      ped.mesh.root.rotation.x = Math.PI / 2;
      ped.mesh.root.position.y = -0.4;
      ped.hpBar.sprite.visible = false;
      return;
    }
    // Civilians flee; gang members fight back
    if (ped.type === 'gang') {
      ped.state = 'fight';
      // Face attacker
      if (sourcePos) {
        ped.heading = Math.atan2(
          sourcePos.x - ped.pos.x,
          sourcePos.z - ped.pos.z
        );
      }
    } else {
      ped.state = 'panic';
      ped.panicTimer = 5;
      if (sourcePos) {
        ped.heading = Math.atan2(ped.pos.x - sourcePos.x, ped.pos.z - sourcePos.z);
      }
    }
  }

  // ─────────────────────────────────────────────────────────
  function update(dt, playerPos, vehiclePos, inVehicle, gunFired, wantedLevel, onPlayerDamage) {
    const focus = inVehicle ? vehiclePos : playerPos;
    for (const [index, ped] of peds.entries()) {
      if (world.isCity && Math.hypot(ped.pos.x - focus.x, ped.pos.z - focus.z) > 400) {
        const angle = index * 2.4;
        const road = world.map.nearest({ x: focus.x + Math.cos(angle) * (35 + index * 4),
          z: focus.z + Math.sin(angle) * (35 + index * 4) }, true);
        if (road) {
          const s = road.segment, dx = s.b.x - s.a.x, dz = s.b.z - s.a.z;
          const len = Math.hypot(dx, dz), offset = s.width / 2 + 1;
          ped.pos.set(road.x + dz / len * offset, 0, road.z - dx / len * offset);
          ped.patrolOrigin = { x: ped.pos.x, z: ped.pos.z };
          ped.patrolHeading = Math.atan2(dx, dz);
          ped.heading = ped.patrolHeading; ped.waypointDir = 1;
          ped.state = 'walk'; ped.health = ped.maxHealth; ped.mesh.root.rotation.x = 0;
        }
      }
      if (ped.state === 'dead') {
        ped.hpBar.sprite.visible = false;
        continue;
      }

      const activeThreat = inVehicle ? vehiclePos : playerPos;
      const dxThreat = activeThreat.x - ped.pos.x;
      const dzThreat = activeThreat.z - ped.pos.z;
      const distThreat = Math.hypot(dxThreat, dzThreat);

      // Gunshot panic — all within 30m scatter
      if (gunFired) {
        const d = playerPos.distanceTo(ped.pos);
        if (d < 30) {
          if (ped.type === 'gang' && d < 14) {
            ped.state = 'fight';
          } else {
            ped.state = 'panic';
            ped.panicTimer = 5 + Math.random() * 3;
            ped.heading = Math.atan2(ped.pos.x - playerPos.x, ped.pos.z - playerPos.z) + (Math.random() - 0.5) * 1.0;
          }
        }
      }

      // Vehicle proximity threat
      if (distThreat < 9 && inVehicle && ped.state !== 'fight') {
        ped.state = 'panic';
        ped.panicTimer = 3;
        ped.heading = Math.atan2(-dxThreat, -dzThreat) + (Math.random() - 0.5) * 0.6;
      }

      // On-foot player proximity
      if (distThreat < 5 && !inVehicle && ped.state !== 'fight' && ped.type === 'civilian') {
        ped.state = 'flee';
        ped.heading = Math.atan2(-dxThreat, -dzThreat);
        ped.panicTimer = 2;
      }

      // Gang always hostile at high wanted
      if (ped.type === 'gang' && wantedLevel >= 3 && ped.state === 'walk') {
        ped.state = 'fight';
      }

      // Panic/flee timer
      if ((ped.state === 'panic' || ped.state === 'flee') && ped.state !== 'fight') {
        ped.panicTimer -= dt;
        if (ped.panicTimer <= 0 && distThreat > 14) ped.state = 'walk';
      }

      // Fight state — move toward player and attack
      if (ped.state === 'fight') {
        ped.heading = Math.atan2(dxThreat, dzThreat);
        ped.attackTimer += dt;

        if (distThreat < 2.0 && ped.attackTimer >= ped.attackCooldown) {
          ped.attackTimer = 0;
          onPlayerDamage?.(ped.type === 'gang' ? 14 : 8);
        }

        // Back off if too close
        if (distThreat < 1.2) {
          ped.heading += Math.PI;
        }
      }

      const isFleeing = ped.state === 'panic' || ped.state === 'flee';
      const isFighting = ped.state === 'fight';
      const spd = isFighting
        ? (distThreat > 3 ? 4.5 : 1.0)
        : isFleeing ? 4.8 : ped.speed;

      // Movement
      if (ped.state !== 'idle') {
        const stepX = Math.sin(ped.heading), stepZ = Math.cos(ped.heading);
        const yieldToTraffic = world.isCity && !isFleeing && !isFighting && world.trafficCars?.some(car => {
          if (car.from < 0 || Math.abs(car.pos.y - ped.pos.y) > 1.5) return false;
          const dx = car.pos.x - ped.pos.x, dz = car.pos.z - ped.pos.z;
          return dx * stepX + dz * stepZ > -1 && dx * stepX + dz * stepZ < car.halfLen + 3 &&
            Math.abs(dx * stepZ - dz * stepX) < car.halfW + 0.9;
        });
        const movement = yieldToTraffic ? 0 : spd * dt;
        ped.pos.x += stepX * movement;
        ped.pos.z += stepZ * movement;
        ped.pos.x = THREE.MathUtils.clamp(ped.pos.x, bounds.minX, bounds.maxX);
        ped.pos.z = THREE.MathUtils.clamp(ped.pos.z, bounds.minZ, bounds.maxZ);

        // Sidewalk patrol bounce
        if (world.isCity && !isFleeing && !isFighting) {
          if (!ped.patrolOrigin) {
            const road = world.map.nearest(ped.pos, true);
            if (road) {
              ped.patrolOrigin = { x: ped.pos.x, z: ped.pos.z };
              ped.patrolHeading = Math.atan2(road.segment.b.x - road.segment.a.x, road.segment.b.z - road.segment.a.z);
            }
          }
          if (ped.patrolOrigin) {
            if (Math.hypot(ped.pos.x - ped.patrolOrigin.x, ped.pos.z - ped.patrolOrigin.z) > 25) {
              ped.patrolOrigin = { x: ped.pos.x, z: ped.pos.z };
              ped.waypointDir *= -1; ped.state = 'idle'; ped.idleTimer = 1.5;
            }
            const target = ped.patrolHeading + (ped.waypointDir < 0 ? Math.PI : 0);
            const delta = Math.atan2(Math.sin(target - ped.heading), Math.cos(target - ped.heading));
            ped.heading += delta * Math.min(1, dt * 2.5);
          }
        } else if (!world.isCity && !isFleeing && !isFighting) {
          const dz = ped.pos.z - ped.waypointZ;
          if (Math.abs(dz) > 36) {
            ped.waypointDir *= -1;
            ped.idleTimer = 1 + Math.random() * 2;
            ped.state = 'idle';
          }
          const tH = ped.waypointDir > 0 ? Math.PI : 0;
          let dh = tH - ped.heading;
          while (dh >  Math.PI) dh -= Math.PI * 2;
          while (dh < -Math.PI) dh += Math.PI * 2;
          ped.heading += dh * Math.min(1, dt * 2.5);
        }
      } else {
        ped.idleTimer -= dt;
        if (ped.idleTimer <= 0) { ped.state = 'walk'; ped.waypointDir *= -1; }
      }

      // Snap to ground
      ped.pos.y = world.getSurfaceAt(ped.pos.x, ped.pos.z, ped.pos.y).y;

      // Animation
      ped.animPhase += dt * (isFleeing || isFighting ? 14 : 7) * (ped.state === 'idle' ? 0.1 : 1);
      const swing = Math.sin(ped.animPhase) * (isFleeing || isFighting ? 0.88 : 0.52);
      const bob   = Math.abs(Math.cos(ped.animPhase)) * (isFleeing || isFighting ? 0.09 : 0.04);
      ped.mesh.leftLeg.rotation.x  =  swing;
      ped.mesh.rightLeg.rotation.x = -swing;
      ped.mesh.leftArm.rotation.x  = -swing * 0.8;
      ped.mesh.rightArm.rotation.x =  swing * 0.8;
      ped.mesh.body.position.y     =  bob;

      // Punching animation for fight
      if (isFighting && distThreat < 2.5) {
        const punchPhase = (ped.attackTimer / ped.attackCooldown);
        ped.mesh.rightArm.rotation.x = -Math.sin(punchPhase * Math.PI) * 1.5;
      }

      ped.mesh.root.position.copy(ped.pos);
      ped.mesh.root.rotation.y = ped.heading;

      // Health bar
      ped.hpBarTimer -= dt;
      const showBar = ped.hpBarTimer > 0 && ped.health < ped.maxHealth;
      if (showBar) {
        drawHealthBar(ped.hpBar, ped.health, ped.maxHealth);
        ped.hpBar.sprite.position.set(ped.pos.x, ped.pos.y + 2.2, ped.pos.z);
        ped.hpBar.sprite.visible = true;
      } else {
        ped.hpBar.sprite.visible = false;
      }
    }
  }

  return { peds, update, applyDamage };
}

// ─────────────────────────────────────────────────────────
function buildPedMesh(skinHex, shirtHex, pantsHex) {
  const root = new THREE.Group();
  const body = new THREE.Group();
  root.add(body);

  const skin  = new THREE.MeshStandardMaterial({ color: skinHex,  roughness: 0.65 });
  const shirt = new THREE.MeshStandardMaterial({ color: shirtHex, roughness: 0.6  });
  const pants = new THREE.MeshStandardMaterial({ color: pantsHex, roughness: 0.72 });
  const shoe  = new THREE.MeshStandardMaterial({ color: 0x1a1a1a, roughness: 0.8  });

  // Torso
  const torso = new THREE.Mesh(new THREE.BoxGeometry(0.38, 0.48, 0.22), shirt);
  torso.position.y = 0.98; torso.castShadow = true;
  body.add(torso);

  // Head
  const head = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.24, 0.22), skin);
  head.position.y = 1.44; head.castShadow = true;
  body.add(head);

  // Arms
  const makeArm = (sx) => {
    const g = new THREE.Group();
    g.position.set(sx * 0.26, 1.08, 0);
    const arm = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.42, 0.11), shirt);
    arm.position.y = -0.21; arm.castShadow = true;
    g.add(arm);
    const cuff = new THREE.Mesh(new THREE.BoxGeometry(0.10, 0.10, 0.10), skin);
    cuff.position.y = -0.52; g.add(cuff);
    body.add(g);
    return g;
  };
  const leftArm  = makeArm(-1);
  const rightArm = makeArm(1);

  // Legs
  const makeLeg = (sx) => {
    const g = new THREE.Group();
    g.position.set(sx * 0.1, 0.72, 0);
    const leg  = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.62, 0.14), pants);
    leg.position.y = -0.31; leg.castShadow = true; g.add(leg);
    const shoeMesh = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.10, 0.22), shoe);
    shoeMesh.position.set(0, -0.65, 0.04); g.add(shoeMesh);
    body.add(g);
    return g;
  };
  const leftLeg  = makeLeg(-1);
  const rightLeg = makeLeg(1);

  return { root, body, torso, leftArm, rightArm, leftLeg, rightLeg };
}
