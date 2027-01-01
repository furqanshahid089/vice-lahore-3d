import * as THREE from 'three';

// Return the first intersection along a camera-to-subject segment.
export function cameraSegmentHit(start, end, box) {
  let near = 0, far = 1;
  for (const [axis, min, max] of [['x', box.minX, box.maxX], ['y', box.minY ?? 0, box.maxY], ['z', box.minZ, box.maxZ]]) {
    const delta = end[axis] - start[axis];
    if (Math.abs(delta) < 1e-6) { if (start[axis] < min || start[axis] > max) return null; continue; }
    let a = (min - start[axis]) / delta, b = (max - start[axis]) / delta;
    if (a > b) [a, b] = [b, a];
    near = Math.max(near, a); far = Math.min(far, b);
    if (near > far) return null;
  }
  return near;
}

export function createCameraRig(camera, game, character, vehicle, world = null, traffic = null) {
  const tmpTargetPos = new THREE.Vector3();
  const tmpLook = new THREE.Vector3();
  const subject = new THREE.Vector3(), offset = new THREE.Vector3();
  return function updateCamera({ dt, elapsed, activePlayerPos, dragging, touchLook, padInput, recoil }) {
  // ── Camera Rig ─────────────────────────────────────────────
  if (!game.started) {
    const sway = Math.sin(elapsed * 0.16) * 5.0;
    camera.position.set(-14 + sway * 0.4, 5.2, 34 + Math.cos(elapsed * 0.12) * 3.0);
    camera.lookAt(8.0, 2.8, -28);
    camera.fov = 58;
    camera.updateProjectionMatrix();

  } else if (game.cutscene) {
    const orbit = elapsed * 0.28;
    const r = game.mode === 'vehicle' ? 9.5 : 5.4;
    tmpTargetPos.set(
      activePlayerPos.x + Math.sin(orbit) * r,
      activePlayerPos.y + 2.1,
      activePlayerPos.z + Math.cos(orbit) * r
    );
    game.camCurrentPos.lerp(tmpTargetPos, Math.min(1, dt * 3));
    camera.position.copy(game.camCurrentPos);
    camera.lookAt(activePlayerPos.x, activePlayerPos.y + 1.2, activePlayerPos.z);
    camera.fov = THREE.MathUtils.lerp(camera.fov, 52, dt * 4);
    camera.updateProjectionMatrix();

  } else if (game.mode === 'vehicle') {
    const targetYaw = vehicle.state.heading;
    let dy = targetYaw - game.camYaw;
    while (dy >  Math.PI) dy -= Math.PI * 2;
    while (dy < -Math.PI) dy += Math.PI * 2;
    if (!dragging && !touchLook && !padInput.lookX) game.camYaw += dy * Math.min(1, dt * (2.6 + Math.min(3, vehicle.state.speed * 0.08)));

    const dist   = 7.4 + Math.min(2.6, vehicle.state.speed * 0.065);
    const height = 2.85 + Math.sin(game.camPitch) * 1.9;
    tmpTargetPos.set(
      vehicle.state.pos.x - Math.sin(game.camYaw) * dist,
      vehicle.state.pos.y + height,
      vehicle.state.pos.z - Math.cos(game.camYaw) * dist
    );
    game.camCurrentPos.lerp(tmpTargetPos, Math.min(1, dt * 8.5));

    const roughShake = (vehicle.state.surfaceType === 'gravel' || vehicle.state.surfaceType === 'sand')
      ? Math.min(0.08, vehicle.state.speed * 0.003)
      : Math.max(0, (vehicle.state.speed - 28) * 0.0025);
    const shakeAmt = roughShake + vehicle.state.hitShake * 0.25 + game.damageFlash * 0.04;
    camera.position.set(
      game.camCurrentPos.x + (Math.random() - 0.5) * shakeAmt,
      game.camCurrentPos.y + (Math.random() - 0.5) * shakeAmt,
      game.camCurrentPos.z + (Math.random() - 0.5) * shakeAmt
    );
    tmpLook.set(
      vehicle.state.pos.x + Math.sin(vehicle.state.heading) * 3.8,
      vehicle.state.pos.y + 1.35,
      vehicle.state.pos.z + Math.cos(vehicle.state.heading) * 3.8
    );
    game.camLookAt.lerp(tmpLook, Math.min(1, dt * 10));
    camera.lookAt(game.camLookAt);
    camera.fov = THREE.MathUtils.lerp(camera.fov, 62 + Math.min(16, vehicle.state.speed * 0.36), Math.min(1, dt * 5));
    camera.updateProjectionMatrix();

  } else {
    // On-foot — third person
    const dist   = 5.4;
    const height = 2.0 + Math.sin(game.camPitch) * 3.4;
    tmpTargetPos.set(
      character.state.pos.x - Math.sin(game.camYaw) * dist,
      character.state.pos.y + height,
      character.state.pos.z - Math.cos(game.camYaw) * dist
    );
    game.camCurrentPos.lerp(tmpTargetPos, Math.min(1, dt * 10));

    // Damage shake
    const dmgShake = game.damageFlash * 0.12;
    camera.position.set(
      game.camCurrentPos.x + (Math.random() - 0.5) * dmgShake,
      game.camCurrentPos.y + (Math.random() - 0.5) * dmgShake,
      game.camCurrentPos.z + (Math.random() - 0.5) * dmgShake
    );

    tmpLook.set(
      character.state.pos.x + Math.sin(game.camYaw) * 2.2,
      character.state.pos.y + 1.5,
      character.state.pos.z + Math.cos(game.camYaw) * 2.2
    );
    game.camLookAt.lerp(tmpLook, Math.min(1, dt * 12));
    camera.lookAt(game.camLookAt);

    const targetFov = 62 + character.state.fovOffset - recoil * 4;
    camera.fov = THREE.MathUtils.lerp(camera.fov, targetFov, Math.min(1, dt * 6));
    camera.updateProjectionMatrix();
  }

  if (game.started && world) {
    subject.copy(activePlayerPos); subject.y += 1.45;
    const distance = subject.distanceTo(camera.position);
    const boxes = [...(world.getCollidersNear?.(subject.x, subject.z, distance + 2) || world.colliders || [])];
    for (const car of traffic?.cars || []) {
      if (car.mesh?.group?.visible === false || !car.pos) continue;
      const length = car.halfLen || (car.spec?.len || 4.6) / 2;
      const width = car.halfW || (car.spec?.w || 2) / 2;
      const h = car.heading || 0, ex = Math.abs(Math.cos(h)) * width + Math.abs(Math.sin(h)) * length;
      const ez = Math.abs(Math.sin(h)) * width + Math.abs(Math.cos(h)) * length;
      boxes.push({ minX: car.pos.x - ex, maxX: car.pos.x + ex, minZ: car.pos.z - ez, maxZ: car.pos.z + ez,
        minY: car.pos.y, maxY: car.pos.y + (car.type === 'bus' ? 3.5 : 2.2) });
    }
    let hit = 1;
    for (const box of boxes) {
      const t = cameraSegmentHit(subject, camera.position, box);
      if (t !== null && t > 0.02) hit = Math.min(hit, t);
    }
    if (hit < 1) {
      offset.subVectors(camera.position, subject);
      camera.position.copy(subject).addScaledVector(offset, Math.max(0.08, hit - 0.35 / Math.max(0.5, distance)));
    }
    const floor = world.getSurfaceAt?.(camera.position.x, camera.position.z, activePlayerPos.y)?.y;
    if (Number.isFinite(floor)) camera.position.y = Math.max(camera.position.y, floor + 0.35);
    if (character.state.mesh) {
      character.state.mesh.visible = game.mode === 'onfoot' && camera.position.distanceTo(subject) > 1.8;
    }
  }
  };
}
