// Separating-axis test between the car's oriented footprint and a world box.
export function vehicleBoxContact(x, z, heading, halfWidth, halfLength, box) {
  const fx = Math.sin(heading), fz = Math.cos(heading);
  const rx = fz, rz = -fx;
  const bx = (box.minX + box.maxX) / 2, bz = (box.minZ + box.maxZ) / 2;
  const bw = (box.maxX - box.minX) / 2, bl = (box.maxZ - box.minZ) / 2;
  let depth = Infinity, nx = 0, nz = 0;
  for (const [ax, az] of [[1, 0], [0, 1], [fx, fz], [rx, rz]]) {
    const distance = (x - bx) * ax + (z - bz) * az;
    const carRadius = halfLength * Math.abs(fx * ax + fz * az) + halfWidth * Math.abs(rx * ax + rz * az);
    const boxRadius = bw * Math.abs(ax) + bl * Math.abs(az);
    const overlap = carRadius + boxRadius - Math.abs(distance);
    if (overlap <= 0) return null;
    if (overlap < depth) {
      depth = overlap;
      const sign = distance < 0 ? -1 : 1;
      nx = ax * sign; nz = az * sign;
    }
  }
  return { depth, nx, nz };
}
