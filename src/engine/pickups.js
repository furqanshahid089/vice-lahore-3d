import * as THREE from 'three';

/**
 * Cash Pickups & Interactive Shops / Garage Bays
 * - Spinning glowing $ cash bundles around Gulberg sidewalks & landmarks
 * - Interactive Garage Repair & Ammo/Armor Shop pads
 */
export function createPickupSystem(scene, world) {
  const cashPickups = [];
  const cashGeo = new THREE.BoxGeometry(0.65, 0.35, 0.35);
  const cashMat = new THREE.MeshStandardMaterial({
    color: 0x16a34a,
    emissive: 0x22c55e,
    emissiveIntensity: 1.2,
    roughness: 0.3,
  });

  const cashCoords = world.isCity ? world.waypoints.slice(0, 12).map(p => ({ x: p.x, z: p.z, val: 250 })) : [
    { x: -21, z: -24, val: 250 }, { x: -21, z: 28, val: 250 },
    { x: 21, z: -40, val: 300 }, { x: 21, z: 10, val: 250 },
    { x: 0, z: -76, val: 500 }, // Liberty Chowk
    { x: 60, z: 0, val: 750 },  // Kalma Flyover crest!
    { x: -46, z: 42, val: 600 }, // Gaddafi Stadium
    { x: 96, z: -24, val: 400 }, // M.M. Alam Rd
  ];

  cashCoords.forEach((c) => {
    const y = world.getSurfaceAt(c.x, c.z).y + 0.65;
    const m = new THREE.Mesh(cashGeo, cashMat);
    m.position.set(c.x, y, c.z);
    scene.add(m);
    cashPickups.push({ mesh: m, pos: new THREE.Vector3(c.x, y, c.z), val: c.val, collected: false, timer: 0 });
  });

  // Interactive Shop & Garage Pads (linked to interior bays!)
  const origin = world.waypoints[0];
  function roadside(p) {
    const road = world.map.nearest(p, true), s = road.segment;
    const dx = s.b.x - s.a.x, dz = s.b.z - s.a.z, len = Math.hypot(dx, dz), offset = s.width / 2 + 1.5;
    return { x: road.x + dz / len * offset, z: road.z - dx / len * offset };
  }
  const pads = world.isCity ? [
    { id: 'garage', label: 'CAR GARAGE ($150 REPAIR)', ...roadside(origin), color: 0x3ce3ce, cost: 150 },
    { id: 'shop', label: 'SHOP ($200)', ...roadside(world.waypoints[8]), color: 0xffca5c, cost: 200 },
  ] : [
    { id: 'garage', label: 'CAR GARAGE ($150 REPAIR)', x: 36, z: 40, color: 0x3ce3ce, cost: 150 },
    { id: 'shop', label: 'TUCK & GEAR SHOP ($200 AMMO/ARMOR)', x: -22, z: -38, color: 0xffca5c, cost: 200 },
  ];

  pads.forEach((pad) => {
    const y = world.getSurfaceAt(pad.x, pad.z).y + 0.05;
    const ring = new THREE.Mesh(
      new THREE.RingGeometry(2.2, 2.6, 28),
      new THREE.MeshBasicMaterial({ color: pad.color, side: THREE.DoubleSide, transparent: true, opacity: 0.85 })
    );
    ring.rotation.x = -Math.PI / 2;
    ring.position.set(pad.x, y, pad.z);
    scene.add(ring);
    pad.ring = ring;
    pad.y = y;
    pad.cooldown = 0;
  });

  function update(dt, elapsed, playerPos, onCollectCash, onEnterPad, serviceRequested = false) {
    for (const c of cashPickups) {
      if (c.collected) {
        c.timer -= dt;
        if (c.timer <= 0) {
          c.collected = false;
          c.mesh.visible = true;
        }
        continue;
      }
      c.mesh.rotation.y = elapsed * 2.4;
      c.mesh.position.y = c.pos.y + Math.sin(elapsed * 3.2) * 0.14;
      if (Math.hypot(playerPos.x - c.pos.x, playerPos.z - c.pos.z) < 2.3 && Math.abs(playerPos.y - c.pos.y) < 2.2) {
        c.collected = true;
        c.mesh.visible = false;
        c.timer = 35;
        onCollectCash?.(c.val);
      }
    }

    for (const pad of pads) {
      pad.cooldown = Math.max(0, pad.cooldown - dt);
      pad.ring.scale.setScalar(1 + Math.sin(elapsed * 3) * 0.06);
      if (serviceRequested && pad.cooldown <= 0 && Math.abs(playerPos.y - pad.y) < 3 &&
          Math.hypot(playerPos.x - pad.x, playerPos.z - pad.z) < 3.0) {
        pad.cooldown = 4.0;
        onEnterPad?.(pad);
      }
    }
  }

  return { cashPickups, pads, update };
}
