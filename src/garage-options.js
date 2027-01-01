export const GARAGE_PAINTS = { coral: 0xff3b5c, blue: 0x247cce, green: 0x16886d, silver: 0xaebac7, black: 0x222834 };
export const GARAGE_RIMS = { chrome: 0xdbe4f0, graphite: 0x505967, gold: 0xd7a34c };

export function normalizeGarage(value = {}) {
  value ||= {};
  return {
    paint: Object.hasOwn(GARAGE_PAINTS, value.paint) ? value.paint : 'coral',
    rims: Object.hasOwn(GARAGE_RIMS, value.rims) ? value.rims : 'chrome',
    spoiler: typeof value.spoiler === 'boolean' ? value.spoiler : true,
  };
}

export function readGarage(storage) {
  try { return normalizeGarage(JSON.parse(storage.getItem('vice-lahore-garage') || '{}') || {}); }
  catch { return normalizeGarage(); }
}
export function writeGarage(storage, value) {
  try { storage.setItem('vice-lahore-garage', JSON.stringify(normalizeGarage(value))); return true; }
  catch { return false; }
}
