import * as THREE from 'three';

/**
 * Missions & Objectives System
 * - 3 playable missions: LIBERTY EXPRESS (timed delivery), GULBERG SPRINT (checkpoint race), HEAT ESCAPE (police evasion)
 * - 3D glowing checkpoint cylinder + HUD timer & status
 */
export function createMissionSystem(scene, world) {
  const catalog = [
    {
      id: 'delivery',
      title: 'LIBERTY EXPRESS',
      desc: 'Reach 3 Gulberg checkpoints before timer expires',
      reward: 1500,
      timeLimit: 65,
      points: [
        { x: 0, z: -84, name: 'LIBERTY CHOWK' },
        { x: 112, z: -20, name: 'M.M. ALAM RD' },
        { x: -24, z: 42, name: 'GADDAFI STADIUM' },
      ],
    },
    {
      id: 'race',
      title: 'FLYOVER TIME TRIAL',
      desc: 'Blast over Kalma Flyover & back to Main Blvd',
      reward: 2000,
      timeLimit: 50,
      points: [
        { x: 60, z: 0, name: 'KALMA FLYOVER CREST' },
        { x: 112, z: 60, name: 'SOUTH M.M. ALAM' },
        { x: 0, z: 14, name: 'MAIN BLVD FINISH' },
      ],
    },
    {
      id: 'escape',
      title: 'LAHORE HEAT ESCAPE',
      desc: 'Survive & clear Heat 2+ police pursuit!',
      reward: 2500,
      timeLimit: 45,
      isEscape: true,
      points: [],
    },
  ];
  if (world.isCity) {
    const checkpoint = i => {
      const { x, z, name } = world.waypoints[i];
      return { x, z, name };
    };
    catalog[0].title = 'LAHORE EXPRESS';
    catalog[0].desc = 'Visit three districts across Lahore';
    catalog[0].timeLimit = 900;
    catalog[0].points = [checkpoint(0), checkpoint(13), checkpoint(16)];
    catalog[1].title = 'CITY ROAD TRIAL';
    catalog[1].desc = 'Reach three city checkpoints';
    catalog[1].timeLimit = 1000;
    catalog[1].points = [checkpoint(8), checkpoint(10), checkpoint(11)];
  }

  // Glowing 3D checkpoint ring
  const cpMesh = new THREE.Mesh(
    new THREE.CylinderGeometry(3.2, 3.2, 16, 24, 1, true),
    new THREE.MeshBasicMaterial({ color: 0x3ce3ce, transparent: true, opacity: 0.32, side: THREE.DoubleSide, depthWrite: false })
  );
  cpMesh.visible = false;
  scene.add(cpMesh);

  let active = null; // { spec, step, timeLeft }

  function startMission(id, callbacks) {
    const spec = catalog.find((m) => m.id === id) || catalog[0];
    active = { spec, step: 0, timeLeft: spec.timeLimit };
    if (spec.isEscape) {
      cpMesh.visible = false;
      callbacks?.onTriggerHeat?.(2);
    } else {
      positionCheckpoint();
    }
    callbacks?.onStart?.(spec);
  }

  function positionCheckpoint() {
    if (!active || active.spec.isEscape) return;
    const pt = active.spec.points[active.step];
    const y = world.getSurfaceAt(pt.x, pt.z).y;
    cpMesh.position.set(pt.x, y + 8, pt.z);
    cpMesh.visible = true;
  }

  function update(dt, elapsed, pos, wantedLevel, callbacks) {
    if (!active) return null;
    active.timeLeft -= dt;

    if (cpMesh.visible) {
      cpMesh.rotation.y = elapsed * 1.4;
    }

    if (active.spec.isEscape) {
      if (wantedLevel === 0 && active.timeLeft < active.spec.timeLimit - 4) {
        const reward = active.spec.reward;
        active = null;
        callbacks?.onComplete?.(reward);
        return null;
      }
      if (active.timeLeft <= 0) {
        active = null;
        callbacks?.onFail?.();
        return null;
      }
      return {
        title: active.spec.title,
        objective: `LOSE HEAT (${wantedLevel})`,
        timeLeft: Math.ceil(active.timeLeft),
        target: null,
      };
    }

    const pt = active.spec.points[active.step];
    if (Math.hypot(pos.x - pt.x, pos.z - pt.z) < 5.2) {
      active.step++;
      if (active.step >= active.spec.points.length) {
        const reward = active.spec.reward;
        cpMesh.visible = false;
        active = null;
        callbacks?.onComplete?.(reward);
        return null;
      }
      positionCheckpoint();
      callbacks?.onStep?.(active.spec.points[active.step].name);
    }

    if (active.timeLeft <= 0) {
      cpMesh.visible = false;
      active = null;
      callbacks?.onFail?.();
      return null;
    }

    return {
      title: active.spec.title,
      objective: `${pt.name} (${active.step + 1}/${active.spec.points.length})`,
      timeLeft: Math.ceil(active.timeLeft),
      target: pt,
    };
  }

  function cancel() {
    active = null;
    cpMesh.visible = false;
  }

  function snapshot() {
    return active ? { id: active.spec.id, step: active.step, timeLeft: active.timeLeft } : null;
  }
  function restore(save) {
    const spec = catalog.find(m => m.id === save?.id);
    if (!spec || !Number.isInteger(save.step) || save.step < 0 ||
        save.step >= Math.max(1, spec.points.length) || !Number.isFinite(save.timeLeft) ||
        save.timeLeft <= 0 || save.timeLeft > spec.timeLimit) return false;
    active = { spec, step: save.step, timeLeft: save.timeLeft };
    cpMesh.visible = false;
    if (!spec.isEscape) positionCheckpoint();
    return true;
  }
  return { catalog, startMission, update, cancel, snapshot, restore };
}
