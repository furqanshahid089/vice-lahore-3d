import * as THREE from 'three';

/**
 * Destructible Roadside Props
 * - Trash cans, terracotta flower pots, and Gulberg roadside tea/fruit stalls
 * - Shatter / launch with physics impulse & debris sparks when hit by car, melee, or bullets
 */
export function createDestructibleProps(scene, world, particles) {
  const props = [];
  const trashMat = new THREE.MeshStandardMaterial({ color: 0x2a9d8f, roughness: 0.45, metalness: 0.55 });
  const potMat = new THREE.MeshStandardMaterial({ color: 0xc85a3c, roughness: 0.8 });
  const plantMat = new THREE.MeshStandardMaterial({ color: 0x16a34a, roughness: 0.7 });
  const stallWoodMat = new THREE.MeshStandardMaterial({ color: 0x8b5a2b, roughness: 0.85 });
  const awningMat = new THREE.MeshStandardMaterial({ color: 0xff7b72, roughness: 0.65 });

  const placements = [
    // Trash cans along sidewalks
    { type: 'trash', x: -19.2, z: -48 }, { type: 'trash', x: -19.2, z: -12 },
    { type: 'trash', x: -19.2, z: 24 }, { type: 'trash', x: -19.2, z: 60 },
    { type: 'trash', x: 19.2, z: -52 }, { type: 'trash', x: 19.2, z: -14 },
    { type: 'trash', x: 19.2, z: 20 }, { type: 'trash', x: 19.2, z: 54 },
    // Terracotta flower pots
    { type: 'pot', x: -20.5, z: -36 }, { type: 'pot', x: -20.5, z: 6 },
    { type: 'pot', x: 20.5, z: -38 }, { type: 'pot', x: 20.5, z: 36 },
    { type: 'pot', x: 96, z: -40 }, { type: 'pot', x: 96, z: 28 },
    // Roadside chai/fruit stalls
    { type: 'stall', x: -22.5, z: -6 }, { type: 'stall', x: -22.5, z: 34 },
    { type: 'stall', x: 22.0, z: -46 }, { type: 'stall', x: 98.5, z: -16 },
  ];

  placements.forEach((p) => {
    const g = new THREE.Group();
    const y = world.getSurfaceAt(p.x, p.z).y;
    g.position.set(p.x, y, p.z);

    if (p.type === 'trash') {
      const bin = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.28, 0.85, 10), trashMat);
      bin.position.y = 0.425;
      bin.castShadow = true;
      g.add(bin);
    } else if (p.type === 'pot') {
      const pot = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.26, 0.55, 10), potMat);
      pot.position.y = 0.28;
      pot.castShadow = true;
      g.add(pot);
      const bush = new THREE.Mesh(new THREE.DodecahedronGeometry(0.42, 0), plantMat);
      bush.position.y = 0.72;
      g.add(bush);
    } else {
      const table = new THREE.Mesh(new THREE.BoxGeometry(1.8, 0.85, 1.0), stallWoodMat);
      table.position.y = 0.425;
      table.castShadow = true;
      g.add(table);
      const roof = new THREE.Mesh(new THREE.BoxGeometry(2.0, 0.14, 1.25), awningMat);
      roof.position.y = 1.95;
      roof.rotation.x = 0.12;
      g.add(roof);
      [-0.82, 0.82].forEach((px) => {
        const post = new THREE.Mesh(new THREE.BoxGeometry(0.08, 1.9, 0.08), stallWoodMat);
        post.position.set(px, 0.95, 0.45);
        g.add(post);
      });
    }

    scene.add(g);
    props.push({
      mesh: g,
      pos: new THREE.Vector3(p.x, y, p.z),
      vel: new THREE.Vector3(),
      rotVel: new THREE.Vector3(),
      radius: p.type === 'stall' ? 1.15 : 0.55,
      broken: false,
      respawnTimer: 0,
      originY: y,
      originX: p.x,
      originZ: p.z,
    });
  });

  function hitProp(prop, impX, impY, impZ) {
    if (prop.broken) return;
    prop.broken = true;
    prop.respawnTimer = 25;
    prop.vel.set(impX, impY, impZ);
    prop.rotVel.set((Math.random() - 0.5) * 12, (Math.random() - 0.5) * 12, (Math.random() - 0.5) * 12);
    particles.emitSparks(prop.pos.x, prop.pos.y + 0.5, prop.pos.z, 8);
  }

  function update(dt, playerPos, vehiclePos, vehicleVel, inVehicle) {
    for (const p of props) {
      if (p.broken) {
        p.respawnTimer -= dt;
        if (p.respawnTimer <= 0) {
          p.broken = false;
          p.pos.set(p.originX, p.originY, p.originZ);
          p.vel.set(0, 0, 0);
          p.mesh.position.copy(p.pos);
          p.mesh.rotation.set(0, 0, 0);
          continue;
        }
        p.vel.y -= 18 * dt;
        p.pos.addScaledVector(p.vel, dt);
        if (p.pos.y < p.originY) {
          p.pos.y = p.originY;
          p.vel.y *= -0.3;
          p.vel.x *= 0.65;
          p.vel.z *= 0.65;
          p.rotVel.multiplyScalar(0.6);
        }
        p.mesh.position.copy(p.pos);
        p.mesh.rotation.x += p.rotVel.x * dt;
        p.mesh.rotation.y += p.rotVel.y * dt;
        p.mesh.rotation.z += p.rotVel.z * dt;
        continue;
      }

      // Check car or running player collision
      const srcPos = inVehicle ? vehiclePos : playerPos;
      const dx = p.pos.x - srcPos.x;
      const dz = p.pos.z - srcPos.z;
      const hitDist = (inVehicle ? 1.75 : 0.65) + p.radius;
      if (Math.hypot(dx, dz) < hitDist && Math.abs(srcPos.y - p.pos.y) < 1.8) {
        const len = Math.max(0.1, Math.hypot(dx, dz));
        const spd = inVehicle ? Math.max(6, vehicleVel.length() * 0.9) : 5;
        hitProp(p, (dx / len) * spd, 4.5 + Math.random() * 3, (dz / len) * spd);
      }
    }
  }

  function hitByRay(point, dir) {
    for (const p of props) {
      if (!p.broken && p.pos.distanceTo(point) < p.radius + 0.8) {
        hitProp(p, dir.x * 7, 4, dir.z * 7);
        return true;
      }
    }
    return false;
  }

  return { props, update, hitByRay };
}
