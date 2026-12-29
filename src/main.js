import './style.css';
import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { createWorld } from './engine/world.js';
import { createParticleSystem } from './engine/particles.js';
import { createTrafficManager } from './engine/traffic.js';
import { createVehicleController } from './engine/vehicle.js';
import { createCharacterController } from './engine/character.js';
import { createAudioEngine } from './engine/audio.js';
import { createHudController } from './engine/hud.js';

// ============================================================================
// Renderer & Scene Setup (ACESToneMapping for rich golden-hour coastal contrast)
// ============================================================================
const canvas = document.getElementById('game-canvas');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 0.94;

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(64, window.innerWidth / window.innerHeight, 0.2, 650);

// Selective crisp bloom post-processing (ONLY bright headlights, tailbars, neons & sun glints!)
const composer = new EffectComposer(renderer);
composer.addPass(new RenderPass(scene, camera));
const bloomPass = new UnrealBloomPass(
  new THREE.Vector2(window.innerWidth, window.innerHeight),
  0.18, // crisp cinematic glow without washing out the road
  0.30,
  0.94
);
composer.addPass(bloomPass);
composer.addPass(new OutputPass());

// Build Modular Systems
const world = createWorld(scene, renderer);
const particles = createParticleSystem(scene);
const traffic = createTrafficManager(scene, world);
const vehicle = createVehicleController(scene, world, particles);
const character = createCharacterController(scene, world, particles);
const audio = createAudioEngine();
const hud = createHudController(world, {
  onPromptAction: (action) => {
    if (!game.started) return;
    audio.unlock();
    if (action === 'toggleVehicle') toggleVehicle();
    else if (action === 'summonCar') enterCarAnywhere();
    else if (action === 'repair') {
      vehicle.repair();
      hud.showToast('CAR REPAIRED', 'teal');
    } else if (action === 'weather') {
      const mode = world.cycleWetness();
      hud.showToast(`WEATHER: ${mode.label}`, 'teal');
    } else if (action === 'cutscene') {
      game.cutscene = !game.cutscene;
      hud.setCutscene(game.cutscene);
    } else if (action === 'weapon') {
      game.weaponIdx = (game.weaponIdx + 1) % game.weapons.length;
      hud.showToast(game.weapons[game.weaponIdx].name);
    } else if (action === 'radio') {
      const st = audio.cycleStation();
      hud.showToast(`${st.name} // ${st.track}`);
    }
  },
});

// ============================================================================
// Game & Session State
// ============================================================================
const game = {
  started: false,
  mode: 'onfoot', // 'onfoot' | 'vehicle'
  cutscene: false,
  cash: 12450,
  wantedLevel: 0,
  wantedDecay: 0,
  armor: 82,
  weapons: [
    { name: 'VC-9MM', mag: 12, reserve: 48 },
    { name: 'COAST SMG', mag: 30, reserve: 120 },
  ],
  weaponIdx: 0,
  camYaw: Math.PI, // looking North along Ocean Blvd toward sunset palms & gantry
  camPitch: 0.24,
  camCurrentPos: new THREE.Vector3(-12, 5.2, 26),
  camLookAt: new THREE.Vector3(0, 1.5, 0),
  usingGamepad: false,
};

// ============================================================================
// Input Manager (Keyboard + Mouse + Gamepad Auto-Detection)
// ============================================================================
const keys = new Set();
let jumpQueued = false;

window.addEventListener('keydown', (e) => {
  const code = e.code;
  if (['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(code)) {
    e.preventDefault();
  }
  game.usingGamepad = false;

  if (!keys.has(code)) {
    if (code === 'Space') jumpQueued = true;
    if (game.started) {
      if (code === 'KeyF' || code === 'KeyE') toggleVehicle();
      if (code === 'KeyV') {
        const mode = world.cycleWetness();
        hud.showToast(`WEATHER: ${mode.label}`, 'teal');
      }
      if (code === 'KeyC') {
        game.cutscene = !game.cutscene;
        hud.setCutscene(game.cutscene);
      }
      if (code === 'KeyM') {
        const st = audio.cycleStation();
        hud.showToast(`${st.name} // ${st.track}`);
      }
      if (code === 'KeyR' && game.mode === 'vehicle') {
        vehicle.repair();
        hud.showToast('VICE GT REPAIRED', 'teal');
      }
      if (code === 'KeyQ') {
        game.weaponIdx = (game.weaponIdx + 1) % game.weapons.length;
        hud.showToast(game.weapons[game.weaponIdx].name);
      }
      if (code === 'KeyH') {
        hud.toggleControlsDrawer();
      }
    }
  }
  keys.add(code);
});

window.addEventListener('keyup', (e) => keys.delete(e.code));

// Smooth drag-to-orbit or pointer-lock camera look
let dragging = false;
let lastMouseX = 0;
let lastMouseY = 0;

canvas.addEventListener('mousedown', (e) => {
  if (!game.started) return;
  audio.unlock();
  dragging = true;
  lastMouseX = e.clientX;
  lastMouseY = e.clientY;
});
window.addEventListener('mouseup', () => { dragging = false; });
window.addEventListener('mousemove', (e) => {
  if (!game.started) return;
  if (document.pointerLockElement === canvas) {
    game.camYaw -= e.movementX * 0.0032;
    game.camPitch = THREE.MathUtils.clamp(game.camPitch + e.movementY * 0.0024, 0.06, 0.65);
  } else if (dragging) {
    const dx = e.clientX - lastMouseX;
    const dy = e.clientY - lastMouseY;
    lastMouseX = e.clientX;
    lastMouseY = e.clientY;
    game.camYaw -= dx * 0.005;
    game.camPitch = THREE.MathUtils.clamp(game.camPitch + dy * 0.0035, 0.06, 0.65);
  }
});

// Landing buttons
const startOverlay = document.getElementById('start-overlay');
function startGame(inVehicle = false) {
  audio.unlock();
  game.started = true;
  document.getElementById('hud-root').setAttribute('data-started', 'true');
  startOverlay.classList.add('dismissed');
  if (inVehicle) {
    game.mode = 'vehicle';
    vehicle.setDriverVisible(true);
    character.state.pos.copy(vehicle.state.pos);
    game.camYaw = vehicle.state.heading;
    hud.showToast('GULBERG III · DRIVING GT', 'teal');
  } else {
    vehicle.setDriverVisible(false);
    hud.showToast('MAIN BLVD GULBERG · PRESS F TO DRIVE', 'teal');
  }
}
document.getElementById('btn-play').addEventListener('click', () => startGame(false));
document.getElementById('btn-drive-start').addEventListener('click', () => startGame(true));

function enterCarAnywhere() {
  game.mode = 'vehicle';
  vehicle.setDriverVisible(true);
  game.camYaw = vehicle.state.heading;
  hud.showToast('SEATED IN CAR · WASD TO DRIVE', 'teal');
}

function toggleVehicle() {
  if (game.mode === 'vehicle') {
    game.mode = 'onfoot';
    vehicle.setDriverVisible(false);
    const door = vehicle.getDoorPosition();
    character.state.pos.copy(door);
    character.state.heading = vehicle.state.heading;
    game.camYaw = vehicle.state.heading;
    hud.showToast('ON FOOT · PRESS F TO DRIVE', 'teal');
  } else {
    const dist = character.state.pos.distanceTo(vehicle.state.pos);
    if (dist < 7.8) {
      enterCarAnywhere();
    } else {
      // Friendly warp into the car so pressing F always works when player wants to drive!
      enterCarAnywhere();
    }
  }
}

function readInput() {
  let moveX = 0;
  let moveY = 0;
  if (keys.has('KeyA') || keys.has('ArrowLeft')) moveX -= 1;
  if (keys.has('KeyD') || keys.has('ArrowRight')) moveX += 1;
  if (keys.has('KeyW') || keys.has('ArrowUp')) moveY += 1;
  if (keys.has('KeyS') || keys.has('ArrowDown')) moveY -= 1;

  let throttle = keys.has('KeyW') || keys.has('ArrowUp') ? 1 : 0;
  let brake = keys.has('KeyS') || keys.has('ArrowDown') ? 1 : 0;
  let steer = (keys.has('KeyD') || keys.has('ArrowRight') ? 1 : 0) - (keys.has('KeyA') || keys.has('ArrowLeft') ? 1 : 0);
  let handbrake = keys.has('Space');
  let sprint = keys.has('ShiftLeft') || keys.has('ShiftRight');
  let strafe = keys.has('KeyZ');

  // Optional Gamepad polling & auto-glyph detection
  const pads = navigator.getGamepads ? navigator.getGamepads() : [];
  const gp = pads && pads[0];
  if (gp) {
    const lx = Math.abs(gp.axes[0]) > 0.14 ? gp.axes[0] : 0;
    const ly = Math.abs(gp.axes[1]) > 0.14 ? -gp.axes[1] : 0;
    if (lx !== 0 || ly !== 0 || gp.buttons.some((b) => b.pressed)) {
      game.usingGamepad = true;
    }
    if (lx !== 0) { moveX = lx; steer = lx; }
    if (ly !== 0) moveY = ly;
    if (gp.buttons[7]?.value > 0.08) throttle = gp.buttons[7].value;
    if (gp.buttons[6]?.value > 0.08) brake = gp.buttons[6].value;
    if (gp.buttons[0]?.pressed) handbrake = true;
    if (gp.buttons[10]?.pressed) sprint = true;
  }

  const jp = jumpQueued;
  jumpQueued = false;

  return { moveX, moveY, throttle, brake, steer, handbrake, sprint, strafe, jumpPressed: jp };
}

// Handle events emitted by vehicle & character controllers
function handleGameEvent(type, val) {
  if (type === 'driftBank') {
    game.cash += val;
    hud.showToast(`DRIFT +$${val}`, 'teal');
  } else if (type === 'vault') {
    game.cash += val;
    audio.playVault();
    hud.showToast(`VAULT +$${val}`, 'teal');
  } else if (type === 'roll') {
    game.cash += val;
    hud.showToast(`ROLL RECOVERY +$${val}`);
  } else if (type === 'collision') {
    audio.playImpact(val / 20);
    if (val > 8 && game.wantedLevel < 5) {
      game.wantedLevel = Math.min(5, game.wantedLevel + 1);
      game.wantedDecay = 12;
      hud.showToast(`HEAT LEVEL ${game.wantedLevel}`);
    }
  }
}

// Resize cleanly (supports 4K / ultrawide)
window.addEventListener('resize', () => {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
  composer.setSize(window.innerWidth, window.innerHeight);
});

// ============================================================================
// Main Simulation & Render Loop
// ============================================================================
let lastTime = performance.now();
let elapsed = 0;
const tmpTargetPos = new THREE.Vector3();
const tmpLook = new THREE.Vector3();

function animate(now) {
  requestAnimationFrame(animate);
  const dt = Math.min(0.05, (now - lastTime) / 1000);
  lastTime = now;
  elapsed += dt;

  // Gently advance golden hour clock
  world.timeOfDay += dt * 0.004;
  world.update(dt, elapsed);

  const input = game.started ? readInput() : { moveX: 0, moveY: 0, throttle: 0, brake: 0, steer: 0, handbrake: false, sprint: false, strafe: false, jumpPressed: false };

  // Update AI traffic network
  const activePlayerPos = game.mode === 'vehicle' ? vehicle.state.pos : character.state.pos;
  traffic.update(dt, game.mode === 'onfoot' ? character.state.pos : null, vehicle.state.pos, vehicle.state.speed);

  // Shadow frustum follows player so edges z=±145 are never shadow-less
  if (world.sunLight) {
    world.sunLight.position.set(
      activePlayerPos.x + world.wetUniforms.uSunDir.value.x * 140,
      world.wetUniforms.uSunDir.value.y * 140,
      activePlayerPos.z + world.wetUniforms.uSunDir.value.z * 140
    );
    world.sunLight.target.position.copy(activePlayerPos);
    world.sunLight.target.updateMatrixWorld();
  }

  // Update Player Character & Vehicle Physics
  vehicle.update(dt, input, game.mode === 'vehicle', traffic, handleGameEvent);
  character.update(dt, input, game.camYaw, game.mode === 'onfoot', handleGameEvent, traffic);

  // Wanted level decay over time
  if (game.wantedLevel > 0) {
    game.wantedDecay -= dt;
    if (game.wantedDecay <= 0) {
      game.wantedLevel = Math.max(0, game.wantedLevel - 1);
      game.wantedDecay = 10;
    }
  }

  // Speeding heat bump if ripping past highway speed limit
  const speedZone = world.getSpeedZone(activePlayerPos.x, activePlayerPos.z);
  const mph = vehicle.state.speed * 2.237;
  if (game.mode === 'vehicle' && mph > speedZone.limit + 32 && game.wantedLevel === 0) {
    game.wantedLevel = 1;
    game.wantedDecay = 10;
    hud.showToast('SPEED TRAP · HEAT 1');
  }

  // Waypoint proximity check
  const activeWp = world.waypoints[world.activeWaypointIndex];
  if (Math.hypot(activePlayerPos.x - activeWp.x, activePlayerPos.z - activeWp.z) < 6.5) {
    game.cash += 500;
    const next = world.advanceWaypoint();
    hud.showToast(`ARRIVED +$500 · NEXT: ${next.name}`, 'teal');
  }

  // Update particles & rain
  particles.update(dt, activePlayerPos, world.wetness);

  // Audio synthesizer update
  audio.update(dt, game.mode === 'vehicle', vehicle.state.speed, vehicle.state.rpm);

  // --- Dynamic Camera Rig ---
  if (!game.started) {
    // Crisp, vivid golden-hour landing shot framing the WIDE Main Blvd Gulberg, colorful buildings, palms, car & Liberty Chowk!
    const sway = Math.sin(elapsed * 0.16) * 5.0;
    camera.position.set(-14 + sway * 0.4, 5.2, 34 + Math.cos(elapsed * 0.12) * 3.0);
    camera.lookAt(8.0, 2.8, -28);
    camera.fov = 58;
    camera.updateProjectionMatrix();
  } else if (game.cutscene) {
    // Sweeping low coastal cinema orbit around active player/car
    const orbit = elapsed * 0.28;
    const r = game.mode === 'vehicle' ? 9.5 : 5.4;
    tmpTargetPos.set(
      activePlayerPos.x + Math.sin(orbit) * r,
      activePlayerPos.y + 2.1,
      activePlayerPos.z + Math.cos(orbit) * r
    );
    game.camCurrentPos.lerp(tmpTargetPos, Math.min(1, dt * 3));
    camera.position.copy(game.camCurrentPos);
    camera.lookAt(activePlayerPos.x, activePlayerPos.y + 1.2, activePlayerPos.z);
    camera.fov = THREE.MathUtils.lerp(camera.fov, 52, dt * 4);
    camera.updateProjectionMatrix();
  } else if (game.mode === 'vehicle') {
    // Speed-reactive chase camera with spring lag & impact/gravel micro-shake
    const targetYaw = vehicle.state.heading;
    let dy = targetYaw - game.camYaw;
    while (dy > Math.PI) dy -= Math.PI * 2;
    while (dy < -Math.PI) dy += Math.PI * 2;
    if (!dragging) {
      game.camYaw += dy * Math.min(1, dt * (2.6 + Math.min(3, vehicle.state.speed * 0.08)));
    }
    const dist = 7.4 + Math.min(2.6, vehicle.state.speed * 0.065);
    const height = 2.85 + Math.sin(game.camPitch) * 1.9;
    tmpTargetPos.set(
      vehicle.state.pos.x - Math.sin(game.camYaw) * dist,
      vehicle.state.pos.y + height,
      vehicle.state.pos.z - Math.cos(game.camYaw) * dist
    );
    game.camCurrentPos.lerp(tmpTargetPos, Math.min(1, dt * 8.5));

    // High-speed & gravel micro-shake + collision shake
    const roughShake = (vehicle.state.surfaceType === 'gravel' || vehicle.state.surfaceType === 'sand')
      ? Math.min(0.08, vehicle.state.speed * 0.003)
      : Math.max(0, (vehicle.state.speed - 28) * 0.0025);
    const shakeAmt = roughShake + vehicle.state.hitShake * 0.25;
    camera.position.set(
      game.camCurrentPos.x + (Math.random() - 0.5) * shakeAmt,
      game.camCurrentPos.y + (Math.random() - 0.5) * shakeAmt,
      game.camCurrentPos.z + (Math.random() - 0.5) * shakeAmt
    );

    tmpLook.set(
      vehicle.state.pos.x + Math.sin(vehicle.state.heading) * 3.8,
      vehicle.state.pos.y + 1.35,
      vehicle.state.pos.z + Math.cos(vehicle.state.heading) * 3.8
    );
    game.camLookAt.lerp(tmpLook, Math.min(1, dt * 10));
    camera.lookAt(game.camLookAt);

    const targetFov = 62 + Math.min(16, vehicle.state.speed * 0.36);
    camera.fov = THREE.MathUtils.lerp(camera.fov, targetFov, Math.min(1, dt * 5));
    camera.updateProjectionMatrix();
  } else {
    // Third-person on-foot camera with subtle sprint FOV kick
    const dist = 5.4;
    const height = 2.0 + Math.sin(game.camPitch) * 3.4;
    tmpTargetPos.set(
      character.state.pos.x - Math.sin(game.camYaw) * dist,
      character.state.pos.y + height,
      character.state.pos.z - Math.cos(game.camYaw) * dist
    );
    game.camCurrentPos.lerp(tmpTargetPos, Math.min(1, dt * 10));
    camera.position.copy(game.camCurrentPos);

    tmpLook.set(
      character.state.pos.x + Math.sin(game.camYaw) * 2.2,
      character.state.pos.y + 1.5,
      character.state.pos.z + Math.cos(game.camYaw) * 2.2
    );
    game.camLookAt.lerp(tmpLook, Math.min(1, dt * 12));
    camera.lookAt(game.camLookAt);

    const targetFov = 62 + character.state.fovOffset;
    camera.fov = THREE.MathUtils.lerp(camera.fov, targetFov, Math.min(1, dt * 6));
    camera.updateProjectionMatrix();
  }

  // Update Vice Coast HUD
  const nearbyCar = game.mode === 'onfoot' && character.state.pos.distanceTo(vehicle.state.pos) < 7.8;
  hud.update({
    pos: activePlayerPos,
    heading: game.mode === 'vehicle' ? vehicle.state.heading : character.state.heading,
    mode: game.mode,
    surfaceType: game.mode === 'vehicle' ? vehicle.state.surfaceType : character.state.surfaceType,
    speedZone,
    cash: game.cash,
    weapon: game.weapons[game.weaponIdx],
    wantedLevel: game.wantedLevel,
    health: game.mode === 'vehicle' ? vehicle.state.health : 100,
    armor: game.armor,
    stamina: character.state.stamina,
    vehicle,
    character,
    trafficCars: traffic.cars,
    activeWaypoint: activeWp,
    radio: audio.getStation(),
    usingGamepad: game.usingGamepad,
    nearbyCar,
  });

  composer.render();
}

requestAnimationFrame(animate);
