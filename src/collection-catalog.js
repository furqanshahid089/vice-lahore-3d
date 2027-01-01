export const CAR_EDITIONS = [
  { id: 'liberty', name: 'Liberty Coral', paint: 'coral', rims: 'chrome', spoiler: true, color: '#ff3b5c' },
  { id: 'canal', name: 'Canal Blue', paint: 'blue', rims: 'graphite', spoiler: false, color: '#247cce' },
  { id: 'garden', name: 'Shalimar Green', paint: 'green', rims: 'gold', spoiler: true, color: '#16886d' },
  { id: 'night', name: 'Gulberg Night', paint: 'black', rims: 'chrome', spoiler: true, color: '#222834' },
  { id: 'silver', name: 'Fort Silver', paint: 'silver', rims: 'gold', spoiler: false, color: '#aebac7' },
];

export const VEHICLE_EXHIBITS = [
  { id: 'gt', name: 'Vice GT', type: 'gt', color: '#ff3b5c' },
  { id: 'sedan', name: 'Lahore Sedan', type: 'sedan', color: '#347c90', spec: { type: 'sedan', len: 4.6, w: 1.96, h: 0.78, cabH: 0.62, cabL: 2.5 } },
  { id: 'suv', name: 'Gulberg SUV', type: 'suv', color: '#258b75', spec: { type: 'suv', len: 4.9, w: 2.08, h: 0.96, cabH: 0.74, cabL: 3.1 } },
  { id: 'van', name: 'City Van', type: 'van', color: '#c5b6a0', spec: { type: 'van', len: 4.5, w: 1.9, h: 1.9, cabH: 0, cabL: 0 } },
];

// Decorative gallery pieces have no equipment or gameplay statistics.
export const GALLERY_PIECES = [
  { name: 'Neon Prism', color: '#35d9c0', shape: 'prism' },
  { name: 'Amber Orbit', color: '#ffc36a', shape: 'orbit' },
  { name: 'Violet Crystal', color: '#a28bff', shape: 'crystal' },
];

export const PROJECT_ISSUES = [
  { title: 'Street coverage varies by district', detail: 'Central Lahore, Gulberg and DHA include additional mapped streets. Other areas still use generated local streets and buildings.', area: 'Map' },
  { title: 'Shared vehicle physics', detail: 'All four vehicle models are playable with different speed, acceleration and grip settings. Their collision dimensions and suspension still use the GT setup.', area: 'Vehicles' },
  { title: 'Device performance varies', detail: 'Resolution adapts during play. Dense scenes can still be limited by CPU or GPU capacity. Try Low graphics in Settings.', area: 'Performance' },
  { title: 'Local saves only', detail: 'Positions and active missions are saved on this browser. Clearing browser storage removes the save.', area: 'Saving' },
  { title: 'Decorative gallery scope', detail: 'The gallery contains inspectable abstract artwork with local visit tracking.', area: 'Collections' },
];

export function findEdition(options) {
  return CAR_EDITIONS.find(e => e.paint === options?.paint && e.rims === options?.rims && e.spoiler === options?.spoiler);
}
