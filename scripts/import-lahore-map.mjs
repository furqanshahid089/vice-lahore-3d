// Convert OpenStreetMap Overpass "out geom" exports to the game's local format.
// Usage: node scripts/import-lahore-map.mjs roads.json buildings.json [street-extract.json ...]
import fs from 'node:fs';
import path from 'node:path';
const [roadsFile, buildingsFile, ...extraFiles] = process.argv.slice(2);
const split = extraFiles.indexOf('--buildings');
const streetFiles = split < 0 ? extraFiles : extraFiles.slice(0, split);
const buildingFiles = [buildingsFile, ...(split < 0 ? [] : extraFiles.slice(split + 1))];
if (!roadsFile || !buildingsFile) throw Error('Provide road and building Overpass exports.');
const origin = { lat: 31.5057, lon: 74.3445 };
const scaleX = 111320 * Math.cos(origin.lat * Math.PI / 180);
const project = p => [Math.round((p.lon - origin.lon) * scaleX), Math.round((origin.lat - p.lat) * 111320)];
const nodes = [], nodeIndex = new Map(), roads = [], names = [], nameIndex = new Map();
function nameId(name) {
  if (!nameIndex.has(name)) { nameIndex.set(name, names.length); names.push(name); }
  return nameIndex.get(name);
}
const seenWays = new Set();
for (const file of [roadsFile, ...streetFiles]) for (const way of JSON.parse(fs.readFileSync(file, 'utf8')).elements) {
  if (way.type !== 'way' || seenWays.has(String(way.id))) continue;
  if (!way.geometry || !way.nodes || way.geometry.length !== way.nodes.length) continue;
  seenWays.add(String(way.id));
  const ids = way.nodes.map((id, i) => {
    const key = String(id);
    if (!nodeIndex.has(key)) { nodeIndex.set(key, nodes.length); nodes.push(project(way.geometry[i])); }
    return nodeIndex.get(key);
  });
  const t = way.tags || {};
  roads.push([t.highway, nameId(t['name:en'] || t.name || t.ref || ''),
    t.oneway === '-1' ? -1 : t.oneway === 'yes' || t.junction === 'roundabout' ? 1 : 0, ids,
    { bridge: t.bridge && t.bridge !== 'no' || false, roundabout: t.junction === 'roundabout' }]);
}
const buildings = [];
const seenBuildings = new Set();
for (const file of buildingFiles) for (const way of JSON.parse(fs.readFileSync(file, 'utf8')).elements) {
  if (way.type !== 'way' || seenBuildings.has(way.id)) continue;
  if (!way.geometry || way.geometry.length < 4) continue;
  seenBuildings.add(way.id);
  const t = way.tags || {};
  const height = Math.max(3, Math.min(80, parseFloat(t.height) || (parseFloat(t['building:levels']) || 2) * 3.1));
  buildings.push([height, t.building || 'yes', way.geometry.slice(0, -1).map(project)]);
}
const output = path.resolve('public/maps/lahore.json');
fs.mkdirSync(path.dirname(output), { recursive: true });
fs.writeFileSync(output, JSON.stringify({ origin, scaleX, nodes, names, roads, buildings }));
console.log(`Wrote ${roads.length} roads, ${nodes.length} nodes and ${buildings.length} building footprints to ${output}`);
