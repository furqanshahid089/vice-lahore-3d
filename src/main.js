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
import { createWeaponSystem } from './engine/weapons.js';
import { createPoliceSystem } from './engine/police.js';
import { createPedestrianSystem } from './engine/pedestrians.js';
import { createDestructibleProps } from './engine/props.js';
import { createPickupSystem } from './engine/pickups.js';
import { createMissionSystem } from './engine/missions.js';

// ============================================================================
// Renderer, Scene & Selective Crisp Bloom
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

const composer = new EffectComposer(renderer);
composer.addPass(new RenderPass(scene, camera));
const bloomPass = new UnrealBloomPass(
  new THREE.Vector2(window.innerWidth, window.innerHeight),
  0.18,
  0.30,
  0.94
);
composer.addPass(bloomPass);
composer.addPass(new OutputPass());

// ============================================================================
// Modular Engine Systems
// ============================================================================
const world = createWorld(scene, renderer);
const particles = createParticleSystem(scene);
const traffic = createTrafficManager(scene, world);
const vehicle = createVehicleController(scene, world, particles);
const character = createCharacterController(scene, world, particles);
const audio = createAudioEngine();
const weapons = createWeaponSystem(scene, particles, audio);
const police = createPoliceSystem(scene, world, particles);
const peds = createPedestrianSystem(scene, world);
const props = createDestructibleProps(scene, world, particles);
const pickups = createPickupSystem(scene, world);
const missions = createMissionSystem(scene, world);

// Register hittable world objects for bullet raycasts
scene.traverse((obj) => {
  if (obj.isMesh && obj !== world.skyMesh && obj !== world.oceanMesh) {
    weapons.registerHittable(obj);
  }
});

// ============================================================================
// Game & Session State
// ============================================================================
const game = {
  started: false,
  mode: 'onfoot',
  cutscene: false,
  paused: false,
  cash: 12450,
  wantedLevel: 0,
  wantedDecay: 0,
  armor: 82,
  weapons: [
    { name: 'VC-9MM', mag: 12, maxMag: 12, reserve: 48 },
    { name: 'COAST SMG', mag: 30, maxMag: 30, reserve: 120 },
  ],
  weaponIdx: 0,
  camYaw: Math.PI,
  camPitch: 0.24,
  camCurrentPos: new THREE.Vector3(3.8, 5.2, 26),
  camLookAt: new THREE.Vector3(0, 1.5, 0),
  usingGamepad: false,
  gunFired: false,
  thunderTimer: 9,
};

const hud = createHudController(world, {
  onPromptAction: (action, arg) => {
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
    } else if (action === 'time') {
      const dn = world.fastForwardTime(4);
      hud.showToast(`TIME: ${dn.label}`, 'teal');
    } else if (action === 'cutscene') {
      game.cutscene = !game.cutscene;
      hud.setCutscene(game.cutscene);
    } else if (action === 'weapon') {
      game.weaponIdx = (game.weaponIdx + 1) % game.weapons.length;
      hud.showToast(game.weapons[game.weaponIdx].name);
    } else if (action === 'radio') {
      const st = audio.cycleStation();
      hud.showToast(`${st.name} // ${st.track}`);
    } else if (action === 'mission') {
      missions.startMission(arg, {
        onStart: (spec) => hud.showToast(`MISSION: ${spec.title}`, 'teal'),
        onTriggerHeat: (lvl) => {
          game.wantedLevel = Math.max(game.wantedLevel, lvl);
          game.wantedDecay = 18;
        },
      });
    } else if (action === 'mechanic') {
      if (game.cash >= 150) {
        game.cash -= 150;
        vehicle.repair();
        audio.playCash();
        hud.showToast('USTAD REPAIRED GT (-$150)', 'teal');
      }
    } else if (action === 'bribe') {
      if (game.cash >= 400 && game.wantedLevel > 0) {
        game.cash -= 400;
        game.wantedLevel = 0;
        audio.playCash();
        hud.showToast('HEAT CLEARED (-$400)', 'teal');
      }
    }
  },
});

// ============================================================================
// Input Manager (Keyboard + Mouse + Gamepad + Touch)
// ============================================================================
const keys = new Set();
let jumpQueued = false;
let meleeQueued = false;

window.addEventListener('keydown', (e) => {
  const code = e.code;
  if (['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(code)) e.preventDefault();
  game.usingGamepad = false;

  if (!keys.has(code)) {
    if (code === 'Space') jumpQueued = true;
    if (code === 'KeyG') meleeQueued = true;
    if (game.started) {
      if (code === 'KeyF' || code === 'KeyE') toggleVehicle();
      if (code === 'KeyV') {
        const mode = world.cycleWetness();
        hud.showToast(`WEATHER: ${mode.label}`, 'teal');
      }
      if (code === 'KeyT') {
        const dn = world.fastForwardTime(4);
        hud.showToast(`TIME: ${dn.label}`, 'teal');
      }
      if (code === 'KeyC') {
        game.cutscene = !game.cutscene;
        hud.setCutscene(game.cutscene);
      }
      if (code === 'KeyM') {
        const st = audio.cycleStation();
        hud.showToast(`${st.name} // ${st.track}`);
      }
      if (code === 'KeyR') {
        if (game.mode === 'vehicle') {
          vehicle.repair();
          hud.showToast('VICE GT REPAIRED', 'teal');
        } else {
          reloadWeapon();
        }
      }
      if (code === 'KeyQ') {
        game.weaponIdx = (game.weaponIdx + 1) % game.weapons.length;
        hud.showToast(game.weapons[game.weaponIdx].name);
      }
      if (code === 'KeyX') fireActiveWeapon();
      if (code === 'KeyH') hud.toggleControlsDrawer();
      if (code === 'KeyP') {
        const open = hud.togglePhoneMenu();
        game.paused = open;
      }
    }
  }
  keys.add(code);
});

window.addEventListener('keyup', (e) => keys.delete(e.code));

let dragging = false;
let dragMoved = 0;
let lastMouseX = 0;
let lastMouseY = 0;

canvas.addEventListener('mousedown', (e) => {
  if (!game.started) return;
  audio.unlock();
  dragging = true;
  dragMoved = 0;
  lastMouseX = e.clientX;
  lastMouseY = e.clientY;
});
window.addEventListener('mouseup', () => {
  if (dragging && dragMoved < 6 && game.started && game.mode === 'onfoot' && !game.paused) {
    fireActiveWeapon();
  }
  dragging = false;
});
window.addEventListener('mousemove', (e) => {
  if (!game.started) return;
  if (dragging) {
    const dx = e.clientX - lastMouseX;
    const dy = e.clientY - lastMouseY;
    dragMoved += Math.abs(dx) + Math.abs(dy);
    lastMouseX = e.clientX;
    lastMouseY = e.clientY;
    game.camYaw -= dx * 0.005;
    game.camPitch = THREE.MathUtils.clamp(game.camPitch + dy * 0.0035, 0.06, 0.65);
  }
});

// Touch Controls auto-activation for mobile/tablets
if ('ontouchstart' in window || navigator.maxTouchPoints > 0) {
  document.getElementById('touch-controls')?.classList.remove('hidden');
}
document.querySelectorAll('#touch-pad [data-key], .touch-actions [data-key]').forEach((btn) => {
  const k = btn.dataset.key;
  btn.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    if (k === 'Space') jumpQueued = true;
    keys.add(k);
  });
  btn.addEventListener('pointerup', () => keys.delete(k));
  btn.addEventListener('pointercancel', () => keys.delete(k));
});
document.getElementById('t-btn-car')?.addEventListener('click', () => game.started && toggleVehicle());
document.getElementById('t-btn-fire')?.addEventListener('click', () => game.started && fireActiveWeapon());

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

function reloadWeapon() {
  const w = game.weapons[game.weaponIdx];
  const need = w.maxMag - w.mag;
  if (need <= 0 || w.reserve <= 0) return;
  const take = Math.min(need, w.reserve);
  w.mag += take;
  w.reserve -= take;
  hud.showToast(`RELOADED ${w.name}`, 'teal');
}

function fireActiveWeapon() {
  if (game.mode !== 'onfoot') return;
  const w = game.weapons[game.weaponIdx];
  const fired = weapons.shoot(
    character.state.pos,
    game.camYaw,
    -game.camPitch * 0.5,
    w.name,
    w.mag,
    (hitPt) => {
      const dir = new THREE.Vector3(Math.sin(game.camYaw), 0, Math.cos(game.camYaw));
      props.hitByRay(hitPt, dir);
      // Bump AI traffic or peds if shot nearby
      for (const tc of traffic.cars) {
        if (tc.pos.distanceTo(hitPt) < 2.8) {
          traffic.applyBump(tc, dir.x * 3, dir.z * 3);
        }
      }
    }
  );
  if (fired) {
    w.mag--;
    game.gunFired = true;
    audio.playGunshot(w.name === 'COAST SMG');
    if (game.wantedLevel < 5 && Math.random() < 0.35) {
      game.wantedLevel = Math.min(5, game.wantedLevel + 1);
      game.wantedDecay = 14;
      hud.showToast(`GUNSHOT · HEAT ${game.wantedLevel}`);
    }
    if (w.mag === 0 && w.reserve > 0) reloadWeapon();
  }
}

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
    if (dist < 8.5) {
      enterCarAnywhere();
    } else {
      hud.showToast('CAR FAR AWAY · PRESS PHONE VALET OR SUMMON');
    }
  }
}

function readInput() {
  let moveX = 0, moveY = 0;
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

  const pads = navigator.getGamepads ? navigator.getGamepads() : [];
  const gp = pads && pads[0];
  if (gp) {
    const lx = Math.abs(gp.axes[0]) > 0.14 ? gp.axes[0] : 0;
    const ly = Math.abs(gp.axes[1]) > 0.14 ? -gp.axes[1] : 0;
    if (lx !== 0 || ly !== 0 || gp.buttons.some((b) => b.pressed)) game.usingGamepad = true;
    if (lx !== 0) { moveX = lx; steer = lx; }
    if (ly !== 0) moveY = ly;
    if (gp.buttons[7]?.value > 0.08) throttle = gp.buttons[7].value;
    if (gp.buttons[6]?.value > 0.08) brake = gp.buttons[6].value;
    if (gp.buttons[0]?.pressed) handbrake = true;
    if (gp.buttons[10]?.pressed) sprint = true;
  }

  const jp = jumpQueued;
  jumpQueued = false;
  const mp = meleeQueued;
  meleeQueued = false;

  return { moveX, moveY, throttle, brake, steer, handbrake, sprint, strafe, jumpPressed: jp, meleePressed: mp };
}

function handleGameEvent(type, val) {
  if (type === 'driftBank') {
    game.cash += val;
    audio.playCash();
    hud.showToast(`DRIFT +$${val}`, 'teal');
  } else if (type === 'vault') {
    game.cash += val;
    audio.playVault();
    hud.showToast(`VAULT +$${val}`, 'teal');
  } else if (type === 'roll') {
    game.cash += val;
    hud.showToast(`ROLL RECOVERY +$${val}`);
  } else if (type === 'melee') {
    audio.playMelee();
    const hitPos = new THREE.Vector3(val.x, val.y, val.z);
    const dir = new THREE.Vector3(Math.sin(character.state.heading), 0, Math.cos(character.state.heading));
    props.hitByRay(hitPos, dir);
    peds.peds.forEach((p) => {
      if (p.pos.distanceTo(hitPos) < 2.2) {
        p.state = 'panic';
        p.panicTimer = 4;
        audio.playNpcVoice('Oye bach ke!');
      }
    });
  } else if (type === 'collision') {
    audio.playImpact(val / 20);
    if (val > 8 && game.wantedLevel < 5) {
      game.wantedLevel = Math.min(5, game.wantedLevel + 1);
      game.wantedDecay = 12;
      hud.showToast(`HEAT LEVEL ${game.wantedLevel}`);
    }
  }
}

window.addEventListener('resize', () => {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
  composer.setSize(window.innerWidth, window.innerHeight);
  bloomPass.setSize(window.innerWidth, window.innerHeight);
});

// ============================================================================
// Main Simulation & Render Loop
// ============================================================================
let lastTime = performance.now();
let elapsed = 0;
const tmpTargetPos = new THREE.Vector3();
const tmpLook = new THREE.Vector3();
const frustum = new THREE.Frustum();
const projScreenMatrix = new THREE.Matrix4();

function animate(now) {
  requestAnimationFrame(animate);
  const dt = Math.min(0.05, (now - lastTime) / 1000);
  lastTime = now;

  if (!game.paused) {
    elapsed += dt;
    world.timeOfDay += dt * 0.012;
  }

  const activePlayerPos = game.mode === 'vehicle' ? vehicle.state.pos : character.state.pos;
  world.update(dt, elapsed, activePlayerPos);

  // Thunder & lightning during heavy rain/puddles weather
  if (world.wetness > 0.78 && !game.paused) {
    game.thunderTimer -= dt;
    if (game.thunderTimer <= 0) {
      game.thunderTimer = 10 + Math.random() * 14;
      world.thunderFlash = 1.0;
      audio.playThunder();
    }
  }

  // Update camera frustum for traffic culling
  camera.updateMatrixWorld();
  projScreenMatrix.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
  frustum.setFromProjectionMatrix(projScreenMatrix);

  const input = (game.started && !game.paused)
    ? readInput()
    : { moveX: 0, moveY: 0, throttle: 0, brake: 0, steer: 0, handbrake: false, sprint: false, strafe: false, jumpPressed: false, meleePressed: false };

  if (!game.paused) {
    traffic.update(dt, game.mode === 'onfoot' ? character.state.pos : null, vehicle.state.pos, vehicle.state.speed, frustum);
    vehicle.update(dt, input, game.mode === 'vehicle', traffic, handleGameEvent);
    character.update(dt, input, game.camYaw, game.mode === 'onfoot', handleGameEvent, traffic);
    police.update(dt, game.wantedLevel, character.state.pos, vehicle.state.pos, game.mode === 'vehicle');
    peds.update(dt, character.state.pos, vehicle.state.pos, game.mode === 'vehicle', game.gunFired);
    props.update(dt, character.state.pos, vehicle.state.pos, vehicle.state.vel, game.mode === 'vehicle');
    weapons.update(dt);
    particles.update(dt, activePlayerPos, world.wetness);

    pickups.update(
      dt,
      elapsed,
      activePlayerPos,
      (val) => {
        game.cash += val;
        audio.playCash();
        hud.showToast(`CASH +$${val}`, 'teal');
      },
      (pad) => {
        if (pad.id === 'garage' && game.cash >= pad.cost && vehicle.state.health < 100) {
          game.cash -= pad.cost;
          vehicle.repair();
          audio.playCash();
          hud.showToast('GARAGE REPAIR -$150', 'teal');
        } else if (pad.id === 'shop' && game.cash >= pad.cost) {
          game.cash -= pad.cost;
          game.armor = 100;
          game.weapons.forEach((w) => { w.reserve += w.maxMag * 2; });
          audio.playCash();
          hud.showToast('ARMOR & AMMO RESUPPLIED -$200', 'teal');
        }
      }
    );
  }
  game.gunFired = false;

  const missionState = !game.paused
    ? missions.update(dt, elapsed, activePlayerPos, game.wantedLevel, {
        onStep: (nextName) => hud.showToast(`CHECKPOINT · NEXT: ${nextName}`, 'teal'),
        onComplete: (reward) => {
          game.cash += reward;
          audio.playCash();
          hud.showToast(`MISSION COMPLETE +$${reward}`, 'teal');
        },
        onFail: () => hud.showToast('MISSION FAILED'),
      })
    : null;

  // Wanted level decay
  if (game.wantedLevel > 0 && !game.paused) {
    game.wantedDecay -= dt;
    if (game.wantedDecay <= 0) {
      game.wantedLevel = Math.max(0, game.wantedLevel - 1);
      game.wantedDecay = 10;
    }
  }
  audio.setSiren(game.wantedLevel > 0 && game.started && !game.paused);
  audio.setTireScreech(game.mode === 'vehicle' && vehicle.state.drifting, dt);

  const speedZone = world.getSpeedZone(activePlayerPos.x, activePlayerPos.z);
  const mph = vehicle.state.speed * 2.237;
  if (game.mode === 'vehicle' && mph > speedZone.limit + 32 && game.wantedLevel === 0) {
    game.wantedLevel = 1;
    game.wantedDecay = 10;
    hud.showToast('SPEED TRAP · HEAT 1');
  }

  const activeWp = world.waypoints[world.activeWaypointIndex];
  if (Math.hypot(activePlayerPos.x - activeWp.x, activePlayerPos.z - activeWp.z) < 6.5) {
    game.cash += 500;
    audio.playCash();
    const next = world.advanceWaypoint();
    hud.showToast(`ARRIVED +$500 · NEXT: ${next.name}`, 'teal');
  }

  audio.update(dt, game.mode === 'vehicle', vehicle.state.speed, vehicle.state.rpm, true);

  // --- Dynamic Camera Rig ---
  if (!game.started) {
    const sway = Math.sin(elapsed * 0.16) * 5.0;
    camera.position.set(-14 + sway * 0.4, 5.2, 34 + Math.cos(elapsed * 0.12) * 3.0);
    camera.lookAt(8.0, 2.8, -28);
    camera.fov = 58;
    camera.updateProjectionMatrix();
  } else if (game.cutscene) {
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

    const targetFov = 62 + character.state.fovOffset + weapons.getRecoil() * 45;
    camera.fov = THREE.MathUtils.lerp(camera.fov, targetFov, Math.min(1, dt * 6));
    camera.updateProjectionMatrix();
  }

  const nearbyCar = game.mode === 'onfoot' && character.state.pos.distanceTo(vehicle.state.pos) < 8.5;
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
    copPositions: police.getCopPositions(),
    missionState,
  });

  composer.render();
}

requestAnimationFrame(animate);
