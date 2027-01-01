import { buttonPressed } from './game-services.js';

export function readGamepad(pad, previous = []) {
  const down = Array.from({ length: 16 }, (_, i) => buttonPressed(pad, i));
  const pressed = i => down[i] && !previous[i];
  const axis = i => {
    const value = pad?.axes?.[i] || 0;
    return Math.abs(value) > 0.16 ? value : 0;
  };
  return {
    down, pressed, x: axis(0), y: -axis(1), lookX: axis(2), lookY: axis(3),
    throttle: pad?.buttons?.[7]?.value || 0,
    brake: pad?.buttons?.[6]?.value || 0,
    active: down.some(Boolean) || [0, 1, 2, 3].some(i => axis(i) !== 0),
  };
}
