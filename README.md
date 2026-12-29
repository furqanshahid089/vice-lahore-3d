# Vice Lahore — Gulberg III Open-World 3D Prototype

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
