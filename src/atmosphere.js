export const WEATHER = {
  clear: { label: 'Clear', wetness: 0.06, fog: 0.00055 },
  damp: { label: 'Damp', wetness: 0.62, fog: 0.0011 },
  rain: { label: 'Rain', wetness: 0.96, fog: 0.0018 },
  fog: { label: 'Fog', wetness: 0.45, fog: 0.0055 },
  smog: { label: 'Smog', wetness: 0.12, fog: 0.0035 },
};

const smogLevels = new WeakMap();

export function applyAtmosphere(scene, world, preset, dt) {
  const weather = WEATHER[preset];
  if (!weather || !scene.fog) return;
  const blend = 1 - Math.exp(-Math.max(0, dt) * 1.8);
  scene.fog.density += (weather.fog - scene.fog.density) * blend;
  const smog = (smogLevels.get(scene) || 0) + ((preset === 'smog' ? 1 : 0) - (smogLevels.get(scene) || 0)) * blend;
  smogLevels.set(scene, smog);
  scene.fog.color.lerp({ r: 0.37, g: 0.29, b: 0.19 }, smog * 0.65);
}
