# Vice Lahore — Open-World 3D Prototype

## Lahore city mode

The default world uses OpenStreetMap major roads across the Lahore region,
with a streamed 3D environment, 29 district and landmark destinations, and
procedural local streets and buildings. Gulberg and DHA street extracts are
also included, along with Walled City building footprints. Six landmarks have stylized 3D models. Traffic includes sedans,
SUVs, rickshaws and buses.

Press **L** or select **Lahore Map** during play to browse destinations, set a
GPS route, or travel to the nearest connected road. Drag the map to pan and
use the wheel or zoom buttons to zoom. The original detailed Gulberg map is
available through Settings or `/?map=gulberg`.

The city is a playable approximation. District pins are approximate centres,
and most buildings and streets outside the included extracts are generated.
Mapped bridges use simplified ramps and decks. Junction signals, street lights,
crosswalks, shop signs, roof details and trees are generated. The map does not
contain every Lahore street or building.

Traffic responds to junction signals and nearby vehicles. Pedestrians yield to
nearby traffic. Graphics presets control the visibility of nearby street and
building details. Collision checks use a spatial index in city mode.

### Map data and attribution

Roads and Walled City footprints are © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright),
available under the [Open Database License](https://opendatacommons.org/licenses/odbl/1-0/).
The derived map database is distributed under the same license. Source exports
are in `data/osm/` and the game data is in `public/maps/lahore.json`.

The exports were obtained through Overpass using these queries

```overpass
[out:json][timeout:180];
way["highway"~"^(motorway|trunk|primary|secondary)$"](31.35,74.12,31.70,74.56);
out geom;
```

```overpass
[out:json][timeout:180];
way["building"](31.588,74.305,31.596,74.322);
out geom;
```

The Gulberg and DHA street exports use the following query with the bounds
`31.495,74.33,31.518,74.36` and `31.455,74.39,31.485,74.42` respectively.

```overpass
[out:json][timeout:90];
way["highway"~"^(tertiary|residential|unclassified)$"](31.495,74.33,31.518,74.36);
out geom;
```

To rebuild the compact game database from the included exports

```bash
node scripts/import-lahore-map.mjs data/osm/lahore-roads.json data/osm/walled-city-buildings.json data/osm/gulberg-streets.json data/osm/dha-streets.json
```

## Gulberg prototype features

A playable Three.js open-world coastal/urban action prototype inspired by **Vice Coast HUD** and set in **Gulberg III, Lahore (`31.5057°N, 74.3445°E`)**.

## Features
- **Gulberg III Map & Landmarks**: Wide multi-lane Main Blvd Gulberg with green bike lanes, Liberty Chowk fountain monument, Kalma Chowk Flyover, M.M. Alam Road, Gaddafi Stadium with floodlights, and Lahore Canal Bank.
- **Wet-Asphalt Shader**: Dynamic weather wetness transitions (`DRY` → `DAMP` → `PUDDLES`) with golden-hour sky & headlight reflections.
- **Sculpted Clearcoat GT Supercar**: Extruded aerodynamic body with automotive clearcoat PBR paint, 5-spoke alloys, GT wing, quad exhausts, 4-corner suspension, weight transfer, drift assist, and damage wireframe.
- **Character Parkour Controller**: State-machine locomotion (`IDLE`, `JOG`, `SPRINT`, `STRAFE`, `JUMP`, `VAULT`, `ROLL_RECOVERY`), slope-aware Foot-IK, and enter/exit vehicle (`F` / `E` or clickable HUD button).
- **AI Spline Traffic**: Multi-lane Catmull-Rom road network with intersection signal compliance, lane reservations, and lane-change avoidance.
- **Vice Lahore HUD**: Zero-blur chamfered obsidian panels, 360° heading compass tape, tactical radar minimap with GPS route spline, radial SVG arc tachometer, car damage wireframe, and procedural Web Audio radio (`VICE FM`, `COAST 98.5`, `DRIFT 104`).

## Run Locally
```bash
npm install
npm run dev
```

## Settings and controls

Open **Settings** during play to choose a graphics preset, toggle the GPS
route or rain overlay, and view the current frame rate. Cash, completed mission
IDs and settings are saved in browser local storage on the current device.
The player position and active mission are not saved.

Keyboard controls include WASD for movement and driving, Shift to sprint,
Space to jump or drift, F or E to enter or exit the car, P for the phone,
V for weather, T for time and C for the cinematic camera. Escape closes or
opens the phone, or closes settings.

With a standard gamepad, use the left stick to move, the right stick to look,
the triggers to drive, A to jump or drift, Y to enter or exit, LB to repair
the car and Start to open the phone. Touch devices have movement and action
buttons and can drag the scene to look around.

## Checks

```bash
npm test
npm run build
```

The test suite covers saved profiles, GPS routing, gamepad input, mission
checkpoints and camera modes.
