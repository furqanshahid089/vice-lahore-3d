import * as THREE from 'three';

/**
 * Day / Night Cycle
 * - 24-hour clock (1 real second = ~1 game minute at normal speed)
 * - Sun & moon arc, sky colour interpolation passed back to world
 * - Street lights, neon signs, building windows auto on/off
 * - Headlights auto-on at dusk/dawn
 */

export const DAY_PHASES = {
  DAWN:     { start: 5.0,  end: 7.0  },
  MORNING:  { start: 7.0,  end: 11.0 },
  NOON:     { start: 11.0, end: 15.0 },
  GOLDEN:   { start: 15.0, end: 19.5 },
  DUSK:     { start: 19.5, end: 21.0 },
  NIGHT:    { start: 21.0, end: 24.0 },  // wraps to 0..5
};

export function createDayNightCycle(world) {
  // Returns per-frame lighting params for world.update to consume
  function getTimeLabel(h) {
    const hh = ((h % 24) + 24) % 24;
    if (hh >= 5  && hh < 7)  return 'DAWN';
    if (hh >= 7  && hh < 11) return 'MORNING';
    if (hh >= 11 && hh < 15) return 'NOON';
    if (hh >= 15 && hh < 19.5) return 'GOLDEN HOUR';
    if (hh >= 19.5 && hh < 21) return 'DUSK';
    return 'NIGHT';
  }

  function getNightFactor(h) {
    const hh = ((h % 24) + 24) % 24;
    if (hh >= 21 || hh < 5) return 1.0;
    if (hh >= 19.5) return THREE.MathUtils.smoothstep(hh, 19.5, 21.0);
    if (hh >= 5 && hh < 7)  return 1.0 - THREE.MathUtils.smoothstep(hh, 5.0, 7.0);
    return 0.0;
  }

  function getSunElevation(h) {
    // Sun rises at 6, peaks at 12, sets at 18
    const hh = ((h % 24) + 24) % 24;
    const angle = ((hh - 6) / 12) * Math.PI; // 0 at sunrise, π at sunset
    return Math.sin(angle); // 0..1..0
  }

  function getSunDir(h) {
    const hh = ((h % 24) + 24) % 24;
    const azimuth = ((hh - 6) / 12) * Math.PI;
    const elev = getSunElevation(h);
    return new THREE.Vector3(
      Math.cos(azimuth) * 0.8,
      Math.max(0.05, elev),
      Math.sin(azimuth) * 0.6
    ).normalize();
  }

  function update(timeOfDay) {
    const h = ((timeOfDay % 24) + 24) % 24;
    const night = getNightFactor(h);
    const sunElev = getSunElevation(h);
    const sunDir = getSunDir(h);

    // Sun light colour & intensity
    const sunColor = new THREE.Color();
    if (h >= 5 && h < 8) {
      sunColor.setHex(0xff9955); // dawn orange
    } else if (h >= 8 && h < 16) {
      sunColor.setHex(0xfff4e0); // midday warm white
    } else if (h >= 16 && h < 20) {
      sunColor.setHex(0xffbd7a); // golden hour
    } else {
      sunColor.setHex(0x334466); // blue night
    }

    const sunIntensity = THREE.MathUtils.lerp(2.2, 0.08, night) * Math.max(0.05, sunElev);

    // Hemisphere sky/ground colours
    const skyColor = new THREE.Color().lerpColors(
      new THREE.Color(0x7cc4e8),
      new THREE.Color(0x405574),
      night
    );
    const groundColor = new THREE.Color().lerpColors(
      new THREE.Color(0xd88255),
      new THREE.Color(0x364052),
      night
    );
    const hemiIntensity = THREE.MathUtils.lerp(0.75, 0.48, night);

    return {
      night,
      sunDir,
      sunColor,
      sunIntensity,
      skyColor,
      groundColor,
      hemiIntensity,
      streetLightsOn: night > 0.3,
      headlightsAuto: night > 0.25,
      label: getTimeLabel(h),
    };
  }

  return { update, getSunDir, getNightFactor };
}
