// Vehicle forward is local +Z. Keep particles at the body surface and carry
// vehicle motion into world space so a turning car leaves a trailing plume.
export function vehicleSmokeEmission(pos, heading, velocity, rear, length, side = 0) {
  const forwardX = Math.sin(heading), forwardZ = Math.cos(heading);
  const offset = rear ? -length / 2 - 0.08 : length * 0.34;
  return {
    x: pos.x + forwardX * offset + forwardZ * side,
    y: pos.y + (rear ? 0.36 : 0.88),
    z: pos.z + forwardZ * offset - forwardX * side,
    vx: velocity.x * 0.55 - forwardX * (rear ? 1.4 : 0.3),
    vz: velocity.z * 0.55 - forwardZ * (rear ? 1.4 : 0.3),
    vy: rear ? 0.12 : 0.4,
    randVY: rear ? 0.12 : 0.22,
  };
}
