import * as THREE from 'three';

export function createCameraRig(camera, game, character, vehicle) {
  const tmpTargetPos = new THREE.Vector3();
  const tmpLook = new THREE.Vector3();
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

  };
}
