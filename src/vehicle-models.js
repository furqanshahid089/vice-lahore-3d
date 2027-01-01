import { VEHICLE_EXHIBITS } from './collection-catalog.js';

const TUNING = {
  // Speeds are in metres per second, acceleration in metres per second squared.
  gt: { maxSpeed: 300 / 3.6, acceleration: 8.5, grip: 1.16, wheelbase: 2.90, steering: 0.60, roll: 0.85 },
  sedan: { maxSpeed: 230 / 3.6, acceleration: 4.8, grip: 1.02, wheelbase: 2.85, steering: 0.57, roll: 1 },
  suv: { maxSpeed: 210 / 3.6, acceleration: 4.1, grip: 0.94, wheelbase: 3.02, steering: 0.54, roll: 1.28 },
  van: { maxSpeed: 170 / 3.6, acceleration: 3.0, grip: 0.86, wheelbase: 2.75, steering: 0.52, roll: 1.4 },
};

// A simple speed-dependent power and resistance model. At full throttle,
// resistance balances available drive force at the configured top speed.
export function longitudinalAcceleration(model, speed, throttle, brake, rolling, grip) {
  const ratio = Math.min(1, Math.max(0, speed) / model.maxSpeed);
  const drive = model.acceleration * (1 - 0.45 * ratio * ratio);
  const drag = Math.max(0, model.acceleration * 0.55 - 0.24) * ratio * ratio;
  let acceleration = 0;
  if (throttle > 0) acceleration += drive * throttle * Math.min(1, grip);
  if (brake > 0) acceleration -= speed > 1.2 ? 9.5 * brake * Math.min(1.2, grip) : 3.5 * brake;
  if (Math.abs(speed) > 0.1) {
    acceleration -= Math.sign(speed) * (drag + rolling);
  }
  return acceleration;
}

export function vehicleModel(id) {
  const exhibit = VEHICLE_EXHIBITS.find(e => e.id === id) || VEHICLE_EXHIBITS[0];
  return { ...exhibit, ...TUNING[exhibit.id] };
}
export function readVehicleModel(storage) {
  try { return vehicleModel(storage.getItem('vice-lahore-model')).id; }
  catch { return 'gt'; }
}
export function writeVehicleModel(storage, id) {
  try { storage.setItem('vice-lahore-model', vehicleModel(id).id); return true; }
  catch { return false; }
}
