import './style.css';
import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { createWorld, WORLD_BOUNDS as worldBounds } from './engine/world.js';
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
import { QUALITY, loadProfile, saveProfile } from './game-services.js';
import { readGamepad } from './game-input.js';
import { createCameraRig } from './camera-rig.js';
import { loadLahoreData, createLahoreWorld } from './engine/lahore-world.js';
import { createLahoreTraffic } from './engine/lahore-traffic.js';
import { createLahoreAtlas } from './lahore-atlas.js';
import { GARAGE_PAINTS, GARAGE_RIMS, readGarage, writeGarage } from './garage-options.js';
import { WEATHER, applyAtmosphere } from './atmosphere.js';
import { createInterior } from './interior.js';
import { readCheckpoint } from './checkpoint.js';
import { createCollectionHub } from './collection-hub.js';
import { readVehicleModel, writeVehicleModel } from './vehicle-models.js';
import { createRenderBudget } from './render-budget.js';
import { readGalleryProgress, visitGalleryPiece } from './gallery-progress.js';
import './ui-polish.css';

const profile = loadProfile(window.localStorage);
let settingsOpen = false;
let atlas = null;
let previousPad = [];
let padInput = readGamepad(null);
let saveTimer = 0;

// ─────────────────────────────────────────────────────────────
// Renderer
// ─────────────────────────────────────────────────────────────
const canvas = document.getElementById('game-canvas');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 0.94;

const scene = new THREE.Scene();
const nightFill = new THREE.AmbientLight(0xa9c2e9, 0);
scene.add(nightFill);
const camera = new THREE.PerspectiveCamera(64, window.innerWidth / window.innerHeight, 0.2, 650);

const composer = new EffectComposer(renderer);
composer.addPass(new RenderPass(scene, camera));
const bloomPass = new UnrealBloomPass(new THREE.Vector2(window.innerWidth, window.innerHeight), 0.18, 0.30, 0.94);
composer.addPass(bloomPass);
composer.addPass(new OutputPass());
const renderBudget = createRenderBudget();

function applyQuality() {
  const quality = QUALITY[profile.quality];
  const ratio = Math.min(window.devicePixelRatio || 1, quality.pixelRatio);
  renderBudget.reset(ratio);
  renderer.setPixelRatio(ratio);
  renderer.shadowMap.enabled = quality.shadows;
  bloomPass.enabled = quality.bloom;
  bloomPass.strength = quality.bloomStrength;
  const clouds = world.skyMesh?.material?.uniforms?.uClouds;
  if (clouds) clouds.value = quality.clouds;
  composer.setPixelRatio(ratio);
  world.detailDistance = quality.detailDistance;
  const shadow = world.sunLight?.shadow;
  if (shadow && shadow.mapSize.x !== quality.shadowSize) {
    shadow.map?.dispose();
    shadow.map = null;
    shadow.mapSize.set(quality.shadowSize, quality.shadowSize);
  }
}

// ─────────────────────────────────────────────────────────────
// Engine Systems
// ─────────────────────────────────────────────────────────────
const detailedGulberg = new URLSearchParams(location.search).get('map') === 'gulberg';
const world = detailedGulberg ? createWorld(scene, renderer) : createLahoreWorld(scene, await loadLahoreData(), renderer);
world.wetnessModes = Object.entries(WEATHER).map(([id, w]) => ({ id, target: w.wetness, label: w.label.toUpperCase() }));
world.wetnessModeIndex = 1;
if (world.isCity) {
  document.title = 'Vice Lahore — City Map';
  document.querySelector('.hero-tagline').textContent = 'Gulberg · Walled City · Shalimar Gardens · Lahore Fort';
}
applyQuality();
const particles = createParticleSystem(scene);
const traffic = world.isCity ? createLahoreTraffic(scene, world) : createTrafficManager(scene, world);
const vehicle  = createVehicleController(scene, world, particles);
vehicle.setModel(readVehicleModel(window.localStorage));
const character = createCharacterController(scene, world, particles);
let initialHeading = Math.PI;
if (world.isCity) {
  const spawn = world.waypoints[0];
  const road = world.map.nearest(spawn, true);
  if (road) {
    initialHeading = Math.atan2(road.segment.b.x - road.segment.a.x, road.segment.b.z - road.segment.a.z);
    vehicle.state.pos.set(spawn.x, 0.04, spawn.z);
    vehicle.state.heading = initialHeading;
    character.state.pos.set(spawn.x + Math.cos(initialHeading) * 4, 0, spawn.z - Math.sin(initialHeading) * 4);
    character.state.heading = initialHeading;
  }
}
const audio    = createAudioEngine();
const weapons  = createWeaponSystem(scene, particles, audio);
const police   = createPoliceSystem(scene, world, particles, weapons);   // FIX: pass weapons so cops are hittable
const peds     = createPedestrianSystem(scene, world);
const props    = createDestructibleProps(scene, world, particles);
const pickups  = createPickupSystem(scene, world);
const missions = createMissionSystem(scene, world);

// Register static world objects as bullet targets (exclude sky, ocean, ground planes)
scene.traverse((obj) => {
  if (obj.isMesh && obj !== world.skyMesh && obj !== world.oceanMesh) {
    weapons.registerHittable(obj);
  }
});

// ─────────────────────────────────────────────────────────────
// Game State
// ─────────────────────────────────────────────────────────────
const game = {
  started: false,
  mode: 'onfoot',        // 'onfoot' | 'vehicle'
  cutscene: false,
  paused: false,

  // Economy
  cash: profile.cash,

  // Wanted system
  wantedLevel: 0,
  wantedDecay: 0,
  wantedCooldown: 0,    // brief immune window after bribe/escape

  // Player vitals
  health: 100,           // FIX: was missing — now tracked
  armor: 82,
  healCooldown: 0,       // passive slow regen timer

  // Weapons — 6 total (FIST is always slot 0)
  weapons: [
    { name: 'FIST',      mag: 999, maxMag: 999, reserve: 999 },
    { name: 'VC-9MM',    mag: 12,  maxMag: 12,  reserve: 48  },
    { name: 'COAST SMG', mag: 30,  maxMag: 30,  reserve: 120 },
    { name: 'LAHORE SG', mag: 2,   maxMag: 2,   reserve: 16  },
    { name: 'GT SNIPER', mag: 5,   maxMag: 5,   reserve: 20  },
    { name: 'RPG-7',     mag: 1,   maxMag: 1,   reserve: 4   },
  ],
  weaponIdx: 1,  // start on pistol

  // Camera
  camYaw: initialHeading,
  camPitch: 0.24,
  camCurrentPos: new THREE.Vector3(3.8, 5.2, 26),
  camLookAt: new THREE.Vector3(0, 1.5, 0),

  // Misc
  usingGamepad: false,
  gunFired: false,
  thunderTimer: 9,
  autoFire: false,       // SMG hold-to-fire flag
  lastAutoFire: 0,

  // Screen-space effects
  damageFlash: 0,        // red vignette on hit
  healFlash: 0,          // green vignette on heal
};

// ─────────────────────────────────────────────────────────────
// HUD Controller
// ─────────────────────────────────────────────────────────────
const hud = createHudController(world, {
  onPhoneChange: (open) => { game.paused = open || settingsOpen || Boolean(atlas?.isOpen); },
  onPromptAction: (action, arg) => {
    if (!game.started) return;
    audio.unlock();
    switch (action) {
      case 'toggleVehicle': toggleVehicle(); break;
      case 'summonCar':     summonCar(); break;
      case 'repair':
        vehicle.repair();
        hud.showToast('CAR REPAIRED', 'teal');
        break;
      case 'weather': {
        const mode = world.cycleWetness();
        hud.showToast(`WEATHER: ${mode.label}`, 'teal');
        break;
      }
      case 'time': {
        const dn = world.fastForwardTime(4);
        hud.showToast(`TIME: ${dn.label}`, 'teal');
        break;
      }
      case 'cutscene':
        game.cutscene = !game.cutscene;
        hud.setCutscene(game.cutscene);
        break;
      case 'weapon':
        game.weaponIdx = (game.weaponIdx + 1) % game.weapons.length;
        hud.showToast(game.weapons[game.weaponIdx].name);
        break;
      case 'radio': {
        const st = audio.cycleStation();
        hud.showToast(`${st.name} // ${st.track}`);
        break;
      }
      case 'mission':
        missions.cancel();
        activeMissionId = arg;
        missions.startMission(arg, {
          onStart: (spec) => hud.showToast(`MISSION: ${spec.title}`, 'teal'),
          onTriggerHeat: (lvl) => {
            game.wantedLevel = Math.max(game.wantedLevel, lvl);
            game.wantedDecay = 18;
          },
        });
        game.paused = false;
        hud.togglePhoneMenu(false);
        break;
      case 'mechanic':
        if (game.cash >= 150 && vehicle.state.health < 100) {
          game.cash -= 150;
          vehicle.repair();
          audio.playCash();
          hud.showToast('USTAD REPAIRED GT (-$150)', 'teal');
        } else {
          hud.showToast('CAR IS ALREADY FINE');
        }
        break;
      case 'bribe':
        if (game.cash >= 400 && game.wantedLevel > 0) {
          game.cash -= 400;
          game.wantedLevel = 0;
          game.wantedCooldown = 20;
          audio.playCash();
          hud.showToast('HEAT CLEARED (-$400)', 'teal');
        } else if (game.wantedLevel === 0) {
          hud.showToast('NO HEAT TO CLEAR');
        }
        break;
    }
  },
});

const settingsPanel = document.getElementById('settings-panel');
if (world.isCity) {
  atlas = createLahoreAtlas(world, {
    onOpenChange: open => { if (open) hud.togglePhoneMenu(false); game.paused = open || settingsOpen; },
    onNavigate: (destination, index) => {
      if (index < 0) {
        const custom = { ...destination, name: destination.name || 'Selected road' };
        world.waypoints.push(custom); world.activeWaypointIndex = world.waypoints.length - 1;
      } else world.activeWaypointIndex = index;
      hud.showToast(`GPS · ${destination.name}`, 'teal');
    },
    onTravel: destination => {
      const road = world.map.nearest(destination, true);
      if (!road) return;
      const heading = Math.atan2(road.segment.b.x - road.segment.a.x, road.segment.b.z - road.segment.a.z);
      vehicle.state.pos.set(road.x, 0.04, road.z);
      vehicle.state.vel.set(0, 0, 0);
      vehicle.state.speed = vehicle.state.forwardSpeed = vehicle.state.lateralSpeed = vehicle.state.verticalVel = 0;
      vehicle.state.heading = heading;
      character.state.pos.set(road.x + Math.cos(heading) * (road.segment.width / 2 + 2), 0,
        road.z - Math.sin(heading) * (road.segment.width / 2 + 2));
      character.state.vel.set(0, 0, 0); character.state.verticalVel = 0; character.state.heading = heading;
      game.camYaw = heading;
      const pos = game.mode === 'vehicle' ? vehicle.state.pos : character.state.pos;
      game.camCurrentPos.set(pos.x - Math.sin(heading) * 7, 4, pos.z - Math.cos(heading) * 7);
      game.camLookAt.set(pos.x, 1.4, pos.z);
      world.update(0, 0, pos);
      hud.showToast(`ARRIVED · ${destination.name}`, 'teal');
    },
  });
}
const mapSwitch = document.createElement('a');
mapSwitch.href = detailedGulberg ? '?map=lahore' : '?map=gulberg';
mapSwitch.textContent = detailedGulberg ? 'Open Lahore city map' : 'Open detailed Gulberg map';
mapSwitch.className = 'map-switch-link';
document.querySelector('.settings-card')?.append(mapSwitch);
function setSettingsOpen(open) {
  settingsOpen = open;
  settingsPanel.classList.toggle('hidden', !open);
  if (open) hud.togglePhoneMenu(false);
  if (open && atlas?.isOpen) atlas.setOpen(false);
  game.paused = open || Boolean(atlas?.isOpen) || !document.getElementById('phone-menu').classList.contains('hidden');
  if (open) {
    document.getElementById('settings-progress').textContent = `${profile.completed.length} missions completed`;
  }
}
document.getElementById('btn-settings').addEventListener('click', () => setSettingsOpen(true));
document.getElementById('settings-close').addEventListener('click', () => setSettingsOpen(false));
const qualitySelect = document.getElementById('settings-quality');
const routeToggle = document.getElementById('settings-route');
const rainToggle = document.getElementById('settings-rain');
const weatherSelect = document.getElementById('settings-weather');
let weather = 'damp', autoWeather = false, weatherTimer = 0;
function setWeather(value) {
  if (!Object.hasOwn(WEATHER, value)) return;
  weather = value;
  world.wetnessModeIndex = world.wetnessModes.findIndex(m => m.id === weather);
  world.targetWetness = WEATHER[weather].wetness;
}
const cycleWetness = world.cycleWetness;
world.cycleWetness = () => {
  const mode = cycleWetness();
  weather = mode.id; autoWeather = false; weatherSelect.value = weather;
  return mode;
};
weatherSelect.value = weather;
weatherSelect.addEventListener('change', () => {
  autoWeather = weatherSelect.value === 'auto'; weatherTimer = 0;
  if (!autoWeather) setWeather(weatherSelect.value);
});
const garage = readGarage(window.localStorage);
const paintSelect = document.getElementById('garage-paint');
const rimSelect = document.getElementById('garage-rims');
const spoilerToggle = document.getElementById('garage-spoiler');
for (const [select, options, value] of [[paintSelect, GARAGE_PAINTS, garage.paint], [rimSelect, GARAGE_RIMS, garage.rims]]) {
  for (const key of Object.keys(options)) select.add(new Option(key[0].toUpperCase() + key.slice(1), key));
  select.value = value;
}
spoilerToggle.checked = garage.spoiler;
vehicle.setCustomization(garage);
function updateGarage() {
  Object.assign(garage, { paint: paintSelect.value, rims: rimSelect.value, spoiler: spoilerToggle.checked });
  vehicle.setCustomization(garage); writeGarage(window.localStorage, garage);
}
for (const control of [paintSelect, rimSelect, spoilerToggle]) control.addEventListener('change', updateGarage);
document.getElementById('settings-save').addEventListener('click', () => saveProgress());
document.getElementById('settings-showroom').addEventListener('click', () => {
  setSettingsOpen(false); enterInterior('showroom');
});
qualitySelect.value = profile.quality;
routeToggle.checked = profile.route;
rainToggle.checked = profile.rain;
world.showRoute = profile.route;
world.showRainOverlay = profile.rain;
qualitySelect.addEventListener('change', () => {
  if (Object.hasOwn(QUALITY, qualitySelect.value)) profile.quality = qualitySelect.value;
  applyQuality();
  saveProfile(window.localStorage, profile);
});
routeToggle.addEventListener('change', () => {
  world.showRoute = profile.route = routeToggle.checked;
  saveProfile(window.localStorage, profile);
});
rainToggle.addEventListener('change', () => {
  profile.rain = rainToggle.checked;
  world.showRainOverlay = profile.rain;
  saveProfile(window.localStorage, profile);
});
let activeMissionId = null;
let cachedMissionState = null;

// ─────────────────────────────────────────────────────────────
// Input
// ─────────────────────────────────────────────────────────────
const keys = new Set();
const interior = createInterior(canvas, vehicle.getGtPreview, () => { game.paused = false; keys.clear(); },
  id => visitGalleryPiece(window.localStorage, id));
const interiorPrompt = document.createElement('div');
interiorPrompt.className = 'interior-prompt hidden'; document.body.append(interiorPrompt);
let serviceRequested = false;
const enterButton = document.createElement('button'), serviceButton = document.createElement('button');
enterButton.type = serviceButton.type = 'button';
interiorPrompt.append(enterButton, serviceButton);
enterButton.addEventListener('click', () => {
  const pad = nearbyInterior();
  if (pad) enterInterior(pad.id === 'garage' ? 'showroom' : 'shop');
});
serviceButton.textContent = 'Y · Request service';
serviceButton.addEventListener('click', () => { if (!game.paused) serviceRequested = true; });
function enterInterior(type, exhibitId) {
  game.paused = true; keys.clear(); interior.open(type, exhibitId);
}
const collections = createCollectionHub({
  getGarage: () => garage,
  getModel: vehicle.getModel,
  getGalleryProgress: () => readGalleryProgress(window.localStorage),
  selectModel: id => {
    vehicle.setModel(id); writeVehicleModel(window.localStorage, id);
    vehicle.state.vel.set(0, 0, 0); vehicle.state.speed = 0;
    vehicle.state.forwardSpeed = vehicle.state.lateralSpeed = vehicle.state.verticalVel = 0;
  },
  applyEdition: edition => {
    paintSelect.value = edition.paint; rimSelect.value = edition.rims; spoilerToggle.checked = edition.spoiler;
    vehicle.setModel('gt'); writeVehicleModel(window.localStorage, 'gt');
    updateGarage();
  },
  visit: (type, exhibitId) => { collections.close(false); enterInterior(type, exhibitId); },
  onClose: () => { game.paused = false; keys.clear(); },
});
function openCollections(section = 'cars') {
  if (!game.started) return;
  if (settingsOpen) setSettingsOpen(false);
  hud.togglePhoneMenu(false); keys.clear(); game.paused = true; collections.open(section);
}
document.getElementById('btn-collections').addEventListener('click', () => openCollections());
document.getElementById('settings-collections').addEventListener('click', () => openCollections('issues'));
function nearbyInterior() {
  if (game.mode !== 'onfoot') return null;
  return pickups.pads.find(p => Math.hypot(character.state.pos.x - p.x, character.state.pos.z - p.z) < 3 &&
    Math.abs(character.state.pos.y - p.y) < 3) || null;
}
let jumpQueued   = false;
let meleeQueued  = false;

window.addEventListener('keydown', (e) => {
  const code = e.code;
  if (collections.isOpen) {
    if (code === 'Escape' && !e.repeat) collections.close();
    return;
  }
  if (interior.isOpen && code === 'Escape') { interior.close(); return; }
  if (interior.isOpen) { keys.add(code); return; }
  if (code === 'Escape' && !e.repeat && game.started) {
    if (settingsOpen) setSettingsOpen(false);
    else if (atlas?.isOpen) atlas.setOpen(false);
    else hud.togglePhoneMenu();
    return;
  }
  if (code === 'KeyL' && !e.repeat && game.started && atlas && !settingsOpen) {
    atlas.setOpen(!atlas.isOpen);
    return;
  }
  if (['Space','ArrowUp','ArrowDown','ArrowLeft','ArrowRight'].includes(code)) e.preventDefault();
  game.usingGamepad = false;

  if (!keys.has(code)) {
    if (code === 'Space')  jumpQueued  = true;
    if (code === 'KeyG')   meleeQueued = true;

    if (game.started && !game.paused) {
      if (code === 'KeyJ') {
        const pad = nearbyInterior();
        if (pad) { enterInterior(pad.id === 'garage' ? 'showroom' : 'shop'); return; }
      }
      if (code === 'KeyY') serviceRequested = true;
      if (code === 'KeyF' || code === 'KeyE') toggleVehicle();
      if (code === 'KeyV') { const m = world.cycleWetness(); hud.showToast(`WEATHER: ${m.label}`, 'teal'); }
      if (code === 'KeyT') { const dn = world.fastForwardTime(4); hud.showToast(`TIME: ${dn.label}`, 'teal'); }
      if (code === 'KeyC') { game.cutscene = !game.cutscene; hud.setCutscene(game.cutscene); }
      if (code === 'KeyM') { const st = audio.cycleStation(); hud.showToast(`${st.name} // ${st.track}`); }
      if (code === 'KeyQ') {
        game.weaponIdx = (game.weaponIdx + 1) % game.weapons.length;
        const w = game.weapons[game.weaponIdx];
        hud.showToast(w.name);
        weapons.setActiveWeapon(w.name);
        showWeaponSelectBar();
      }
      if (code === 'KeyX') fireActiveWeapon();
      if (code === 'KeyH') hud.toggleControlsDrawer();
      if (code === 'KeyB') saveProgress();
      if (code === 'Tab') { e.preventDefault(); toggleFullMap(); }
      if (code === 'KeyR') {
        if (game.mode === 'vehicle') { vehicle.repair(); hud.showToast('VEHICLE REPAIRED', 'teal'); }
        else reloadWeapon();
      }
      // SMG auto-fire: hold mouse1 or hold X
      if (code === 'KeyX') game.autoFire = true;
    }
    if (code === 'KeyP' && game.started && !settingsOpen && !atlas?.isOpen) {
      hud.togglePhoneMenu();
    }
  }
  keys.add(code);
});

window.addEventListener('keyup', (e) => {
  keys.delete(e.code);
  if (e.code === 'KeyX') game.autoFire = false;
});
window.addEventListener('blur', () => {
  keys.clear();
  dragging = false;
  game.autoFire = false;
  jumpQueued = meleeQueued = false;
});

// Mouse camera + click-to-fire
let dragging   = false;
let dragMoved  = 0;
let lastMouseX = 0;
let lastMouseY = 0;

canvas.addEventListener('mousedown', (e) => {
  if (!game.started) return;
  audio.unlock();
  if (e.button === 2) {  // Right click = scope toggle
    e.preventDefault();
    const zoom = weapons.toggleScope();
    if (zoom !== null) toggleScopeOverlay(zoom);
    return;
  }
  dragging   = true;
  dragMoved  = 0;
  lastMouseX = e.clientX;
  lastMouseY = e.clientY;
  if (e.button === 0 && game.mode === 'onfoot' && !game.paused) game.autoFire = true;
});
canvas.addEventListener('contextmenu', (e) => e.preventDefault());
window.addEventListener('mouseup', (e) => {
  if (e.button === 0) game.autoFire = false;
  if (dragging && dragMoved < 5 && game.started && game.mode === 'onfoot' && !game.paused) {
    fireActiveWeapon();
  }
  dragging = false;
});
window.addEventListener('mousemove', (e) => {
  if (!dragging || !game.started) return;
  const dx = e.clientX - lastMouseX;
  const dy = e.clientY - lastMouseY;
  dragMoved  += Math.abs(dx) + Math.abs(dy);
  lastMouseX  = e.clientX;
  lastMouseY  = e.clientY;
  game.camYaw   -= dx * 0.005;
  game.camPitch  = THREE.MathUtils.clamp(game.camPitch + dy * 0.0035, 0.06, 0.65);
});

// Touch controls
if ('ontouchstart' in window || navigator.maxTouchPoints > 0) {
  document.getElementById('touch-controls')?.classList.remove('hidden');
}
document.querySelectorAll('#touch-pad [data-key], .touch-actions [data-key], .dpad [data-key], .action-btns [data-key]').forEach((btn) => {
  const k = btn.dataset.key;
  btn.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    btn.setPointerCapture(e.pointerId);
    if (k === 'Space') jumpQueued = true;
    keys.add(k);
  });
  btn.addEventListener('pointerup',     () => keys.delete(k));
  btn.addEventListener('pointercancel', () => keys.delete(k));
  btn.addEventListener('lostpointercapture', () => keys.delete(k));
});
let touchLook = null;
canvas.addEventListener('pointerdown', (e) => {
  if (e.pointerType !== 'touch' || !game.started || game.paused) return;
  e.preventDefault();
  touchLook = { id: e.pointerId, x: e.clientX, y: e.clientY };
  canvas.setPointerCapture(e.pointerId);
});
canvas.addEventListener('pointermove', (e) => {
  if (!touchLook || touchLook.id !== e.pointerId) return;
  game.camYaw -= (e.clientX - touchLook.x) * 0.005;
  game.camPitch = THREE.MathUtils.clamp(game.camPitch + (e.clientY - touchLook.y) * 0.0035, 0.06, 0.65);
  touchLook.x = e.clientX;
  touchLook.y = e.clientY;
});
canvas.addEventListener('lostpointercapture', () => { touchLook = null; });
document.getElementById('t-btn-car')?.addEventListener('click', () => game.started && toggleVehicle());
document.getElementById('t-btn-fire')?.addEventListener('click', () => game.started && fireActiveWeapon());

// Start screen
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
    hud.showToast(world.isCity ? 'LAHORE · DRIVING' : 'GULBERG III · DRIVING', 'teal');
  } else {
    vehicle.setDriverVisible(false);
    hud.showToast(world.isCity ? 'LAHORE · PRESS F TO DRIVE OR L FOR MAP' : 'MAIN BLVD GULBERG · PRESS F TO DRIVE', 'teal');
  }
}
document.getElementById('btn-play').addEventListener('click', () => startGame(false));
document.getElementById('btn-drive-start').addEventListener('click', () => startGame(true));

// ─────────────────────────────────────────────────────────────
// Full-screen map
// ─────────────────────────────────────────────────────────────
let fullMapOpen = false;
const fullMapScreen  = document.getElementById('fullmap-screen');
const fullMapCanvas  = document.getElementById('fullmap-canvas');
const fullMapCtx     = fullMapCanvas?.getContext('2d');

function toggleFullMap() {
  fullMapOpen = !fullMapOpen;
  fullMapScreen?.classList.toggle('hidden', !fullMapOpen);
  game.paused = fullMapOpen;
  if (fullMapOpen) drawFullMap();
}
document.getElementById('btn-map-close')?.addEventListener('click', () => {
  fullMapOpen = false;
  fullMapScreen?.classList.add('hidden');
  game.paused = false;
});

function drawFullMap() {
  if (!fullMapCtx || !fullMapScreen) return;
  const W = fullMapCanvas.width  = fullMapScreen.clientWidth;
  const H = fullMapCanvas.height = fullMapScreen.clientHeight - 80;
  const ctx = fullMapCtx;
  ctx.clearRect(0, 0, W, H);

  if (world.isCity) {
    fullMapScreen.querySelector('.fullmap-title').textContent = 'LAHORE · CITY MAP';
    fullMapScreen.querySelector('.fullmap-sub').textContent = 'Connected road network';
    const b = world.bounds, pad = 24;
    const scale = Math.min((W - pad * 2) / (b.maxX - b.minX), (H - pad * 2) / (b.maxZ - b.minZ));
    const ox = (W - (b.maxX - b.minX) * scale) / 2, oz = (H - (b.maxZ - b.minZ) * scale) / 2;
    const sx = x => ox + (x - b.minX) * scale, sz = z => oz + (z - b.minZ) * scale;
    ctx.fillStyle = '#101a24'; ctx.fillRect(0, 0, W, H);
    for (const kinds of [['local', 'residential', 'unclassified', 'living_street'], ['tertiary', 'secondary'], ['primary', 'trunk', 'motorway']]) {
      ctx.beginPath();
      for (const s of world.map.segments) if (kinds.includes(s.kind)) {
        ctx.moveTo(sx(s.a.x), sz(s.a.z)); ctx.lineTo(sx(s.b.x), sz(s.b.z));
      }
      ctx.strokeStyle = kinds.length === 4 ? '#435762' : kinds[0] === 'tertiary' ? '#718996' : '#c8aa74';
      ctx.lineWidth = kinds.length === 4 ? 0.7 : kinds[0] === 'tertiary' ? 1.2 : 2;
      ctx.stroke();
    }
    const player = game.mode === 'vehicle' ? vehicle.state.pos : character.state.pos;
    const waypoint = world.waypoints[world.activeWaypointIndex];
    if (world.showRoute !== false && waypoint) {
      const route = world.map.route(player, waypoint);
      ctx.beginPath();
      route.forEach((p, i) => i ? ctx.lineTo(sx(p.x), sz(p.z)) : ctx.moveTo(sx(p.x), sz(p.z)));
      ctx.strokeStyle = '#ff806e'; ctx.lineWidth = 2.5; ctx.stroke();
    }
    for (const [p, color, radius] of [[waypoint, '#ff806e', 5], [vehicle.state.pos, '#3ce3ce', 4], [player, '#fff', 5]]) {
      if (!p) continue;
      ctx.beginPath(); ctx.arc(sx(p.x), sz(p.z), radius, 0, Math.PI * 2); ctx.fillStyle = color; ctx.fill();
    }
    ctx.fillStyle = '#e3edf0'; ctx.font = 'bold 13px sans-serif'; ctx.fillText('N ↑', 16, 23);
    return;
  }

  const cx = W / 2, cy = H / 2;
  const scale = Math.min(W, H) / 380;

  // Background
  ctx.fillStyle = '#050810'; ctx.fillRect(0, 0, W, H);

  // Canal
  ctx.fillStyle = '#0d3a4a';
  ctx.fillRect(cx + (-52) * scale, 0, 26 * scale, H);

  // Roads from world data
  if (world.roadSegmentsForMap) {
    world.roadSegmentsForMap.forEach((seg) => {
      ctx.fillStyle = seg.isOverpass ? 'rgba(60,227,206,0.5)' : seg.isMain ? '#2a3040' : '#1e2636';
      ctx.fillRect(
        cx + (seg.x - seg.w / 2) * scale,
        cy + (seg.z - seg.h / 2) * scale,
        seg.w * scale, seg.h * scale
      );
    });
  }

  // Grid
  ctx.strokeStyle = 'rgba(255,255,255,0.04)';
  ctx.lineWidth = 1;
  for (let gx = -200; gx <= 200; gx += 30) {
    ctx.beginPath(); ctx.moveTo(cx + gx * scale, 0); ctx.lineTo(cx + gx * scale, H); ctx.stroke();
  }
  for (let gz = -200; gz <= 200; gz += 30) {
    ctx.beginPath(); ctx.moveTo(0, cy + gz * scale); ctx.lineTo(W, cy + gz * scale); ctx.stroke();
  }

  // GPS route to waypoint
  const activeWp = world.waypoints[world.activeWaypointIndex];
  const pPos = game.mode === 'vehicle' ? vehicle.state.pos : character.state.pos;
  ctx.strokeStyle = '#FF5E57'; ctx.lineWidth = 3 * scale;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(cx + pPos.x * scale, cy + pPos.z * scale);
  ctx.quadraticCurveTo(cx, cy + (pPos.z + activeWp.z) / 2 * scale, cx + activeWp.x * scale, cy + activeWp.z * scale);
  ctx.stroke();

  // Waypoint dot
  ctx.fillStyle = '#FF5E57';
  ctx.beginPath(); ctx.arc(cx + activeWp.x * scale, cy + activeWp.z * scale, 8, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = '#fff'; ctx.font = `bold ${11 * scale}px Rajdhani, sans-serif`;
  ctx.textAlign = 'center';
  ctx.fillText(activeWp.name, cx + activeWp.x * scale, cy + activeWp.z * scale - 14);

  // Traffic cars
  ctx.fillStyle = 'rgba(200,210,230,0.6)';
  for (const c of traffic.cars) {
    ctx.beginPath(); ctx.arc(cx + c.pos.x * scale, cy + c.pos.z * scale, 3, 0, Math.PI * 2); ctx.fill();
  }

  // Police
  for (const cp of police.getCopPositions()) {
    const blink = Math.floor(Date.now() / 300) % 2 === 0;
    ctx.fillStyle = blink ? '#FF5E57' : '#3A86FF';
    ctx.beginPath(); ctx.arc(cx + cp.x * scale, cy + cp.z * scale, 6, 0, Math.PI * 2); ctx.fill();
  }

  // Parked car
  if (game.mode === 'onfoot') {
    ctx.fillStyle = '#00E5C3';
    ctx.fillRect(cx + vehicle.state.pos.x * scale - 5, cy + vehicle.state.pos.z * scale - 5, 10, 10);
  }

  // Player chevron
  ctx.save();
  ctx.translate(cx + pPos.x * scale, cy + pPos.z * scale);
  ctx.rotate(Math.PI - (game.mode === 'vehicle' ? vehicle.state.heading : character.state.heading));
  ctx.fillStyle = '#FFFFFF';
  ctx.beginPath(); ctx.moveTo(0, -12); ctx.lineTo(8, 9); ctx.lineTo(0, 5); ctx.lineTo(-8, 9); ctx.closePath();
  ctx.fill(); ctx.strokeStyle = '#000'; ctx.lineWidth = 2; ctx.stroke();
  ctx.restore();
}

// ─────────────────────────────────────────────────────────────
// Scope overlay
// ─────────────────────────────────────────────────────────────
const scopeOverlay = document.getElementById('scope-overlay');
let scopeZoom = 1;

function toggleScopeOverlay(zoom) {
  const isOn = !scopeOverlay?.classList.contains('hidden');
  if (isOn) {
    scopeOverlay?.classList.add('hidden');
    scopeZoom = 1;
  } else {
    scopeOverlay?.classList.remove('hidden');
    scopeZoom = zoom;
  }
}

// ─────────────────────────────────────────────────────────────
// Crosshair
// ─────────────────────────────────────────────────────────────
const crosshairEl = document.getElementById('crosshair');
function updateCrosshair() {
  const show = game.mode === 'onfoot' && game.started && !game.paused && !game.cutscene;
  crosshairEl?.classList.toggle('hidden', !show);
}

// ─────────────────────────────────────────────────────────────
// Weapon select bar (shows briefly on Q)
// ─────────────────────────────────────────────────────────────
let wsbTimer = 0;
const wsbEl = (() => {
  const div = document.createElement('div');
  div.className = 'weapon-select-bar';
  document.getElementById('hud-root')?.appendChild(div);
  return div;
})();

function showWeaponSelectBar() {
  wsbTimer = 3.0;
  wsbEl.innerHTML = game.weapons.map((w, i) => {
    const def = WEAPON_DEFS[w.name];
    const active = i === game.weaponIdx;
    const ammoTxt = w.name === 'FIST' ? '∞' : `${w.mag}/${w.reserve}`;
    return `<div class="wsb-item${active ? ' active' : ''}">
      <span class="wsb-icon">${def?.icon || '✊'}</span>
      <span class="wsb-name">${w.name === 'FIST' ? 'FIST' : w.name.split(' ')[0]}</span>
      <span class="wsb-ammo">${ammoTxt}</span>
    </div>`;
  }).join('');
  wsbEl.classList.add('visible');
}

// ─────────────────────────────────────────────────────────────
// Save / Load progress
// ─────────────────────────────────────────────────────────────
const mapMode = world.isCity ? 'city' : 'gulberg';
let savedCheckpoint = null, savedData = null, checkpointTimer = 0;
function saveProgress(quiet = false) {
  try {
    const data = {
      cash: game.cash,
      weaponIdx: game.weaponIdx,
      weapons: game.weapons,
      health: game.health,
      armor: game.armor,
      pos: { x: character.state.pos.x, z: character.state.pos.z },
      mapMode, mode: game.mode,
      mission: missions.snapshot(), wantedLevel: game.wantedLevel,
      player: { x: character.state.pos.x, y: character.state.pos.y, z: character.state.pos.z, heading: character.state.heading },
      vehicle: { x: vehicle.state.pos.x, y: vehicle.state.pos.y, z: vehicle.state.pos.z, heading: vehicle.state.heading },
      savedAt: Date.now(),
    };
    localStorage.setItem('viceLahoreSave:' + mapMode, JSON.stringify(data));
    const notif = document.getElementById('save-notif');
    if (notif && !quiet) {
      notif.classList.remove('hidden');
      setTimeout(() => notif.classList.add('hidden'), 2000);
    }
  } catch (err) { /* storage unavailable */ }
}

function loadProgress() {
  try {
    const raw = localStorage.getItem('viceLahoreSave:' + mapMode) || localStorage.getItem('viceLahoreSave');
    if (!raw) return;
    const data = JSON.parse(raw);
    savedCheckpoint = readCheckpoint(data, mapMode, world.bounds || worldBounds);
    if (savedCheckpoint) savedData = data;
  } catch (err) { /* corrupt save */ }
}

function resumeProgress() {
  if (!savedCheckpoint || !savedData) return;
  const p = savedCheckpoint.player, v = savedCheckpoint.vehicle;
  character.state.pos.set(p.x, p.y, p.z); character.state.heading = p.heading;
  vehicle.state.pos.set(v.x, v.y, v.z); vehicle.state.heading = v.heading;
  game.camYaw = savedCheckpoint.mode === 'vehicle' ? v.heading : p.heading;
  for (const key of ['cash', 'health', 'armor', 'wantedLevel']) {
    if (Number.isFinite(savedData[key]) && savedData[key] >= 0) game[key] = savedData[key];
  }
  if (Array.isArray(savedData.weapons) && savedData.weapons.length === game.weapons.length &&
      savedData.weapons.every(item => item && typeof item.name === 'string')) {
    game.weapons = savedData.weapons;
    if (Number.isInteger(savedData.weaponIdx) && savedData.weaponIdx >= 0 &&
        savedData.weaponIdx < game.weapons.length) game.weaponIdx = savedData.weaponIdx;
  }
  game.wantedDecay = 12;
  if (missions.restore(savedData.mission)) activeMissionId = savedData.mission.id;
}

// Load on start
loadProgress();
if (savedCheckpoint) {
  const resume = document.createElement('button'); resume.type = 'button';
  resume.className = 'btn-secondary'; resume.textContent = 'RESUME SAVED GAME';
  resume.addEventListener('click', () => {
    resumeProgress(); startGame(savedCheckpoint.mode === 'vehicle');
  });
  document.querySelector('.hero-btns').append(resume);
}
window.addEventListener('beforeunload', () => { if (game.started) saveProgress(true); });

// Auto-save every 60s
// ─────────────────────────────────────────────────────────────
// Weapon helpers
// ─────────────────────────────────────────────────────────────
function reloadWeapon() {
  const w = game.weapons[game.weaponIdx];
  const need = w.maxMag - w.mag;
  if (need <= 0 || w.reserve <= 0) return;
  const take = Math.min(need, w.reserve);
  w.mag     += take;
  w.reserve -= take;
  hud.showToast(`RELOADED ${w.name}`, 'teal');
}

function fireActiveWeapon() {
  if (game.mode !== 'onfoot') return;
  if (game.health <= 0) return;
  const w = game.weapons[game.weaponIdx];

  const fired = weapons.shoot(
    character.state.pos,
    game.camYaw,
    -game.camPitch * 0.5,
    w.name,
    w.mag,
    (hitPt, hitObj) => {
      const dir = new THREE.Vector3(Math.sin(game.camYaw), 0, Math.cos(game.camYaw));
      props.hitByRay(hitPt, dir);
      // Bump nearby traffic
      for (const tc of traffic.cars) {
        if (tc.pos.distanceTo(hitPt) < 2.8) traffic.applyBump(tc, dir.x * 3, dir.z * 3);
      }
      // Scatter peds near hit
      peds.peds.forEach((p) => {
        if (p.pos.distanceTo(hitPt) < 8) { p.state = 'panic'; p.panicTimer = 5; }
      });
    }
  );

  if (fired) {
    w.mag--;
    game.gunFired = true;
    // FIX: removed duplicate audio.playGunshot — weapons.shoot() already calls it internally
    if (game.wantedLevel < 5 && Math.random() < 0.35 && game.wantedCooldown <= 0) {
      game.wantedLevel = Math.min(5, game.wantedLevel + 1);
      game.wantedDecay = 14;
      hud.showToast(`GUNSHOT · HEAT ${game.wantedLevel}`);
    }
    if (w.mag === 0 && w.reserve > 0) reloadWeapon();
  }
}

// ─────────────────────────────────────────────────────────────
// Vehicle helpers
// ─────────────────────────────────────────────────────────────
function enterCarAnywhere() {
  game.mode = 'vehicle';
  vehicle.setDriverVisible(true);
  game.camYaw = vehicle.state.heading;
  hud.showToast('SEATED IN CAR · WASD TO DRIVE', 'teal');
}

function summonCar() {
  const p = character.state.pos;
  const bounds = world.bounds || worldBounds;
  const candidates = [[5, 0], [-5, 0], [0, 5], [0, -5], [8, 0], [-8, 0]];
  for (const [dx, dz] of candidates) {
    const x = p.x + dx, z = p.z + dz;
    if (x < bounds.minX + 2 || x > bounds.maxX - 2 ||
        z < bounds.minZ + 2 || z > bounds.maxZ - 2) continue;
    if (world.colliders.some(b => x + 2 > b.minX && x - 2 < b.maxX &&
        z + 2 > b.minZ && z - 2 < b.maxZ)) continue;
    if (traffic.cars.some(c => Math.hypot(c.pos.x - x, c.pos.z - z) < 5)) continue;
    vehicle.state.pos.set(x, world.getSurfaceAt(x, z, p.y).y + 0.04, z);
    vehicle.state.vel.set(0, 0, 0);
    vehicle.state.speed = vehicle.state.forwardSpeed = vehicle.state.lateralSpeed = 0;
    vehicle.state.verticalVel = 0;
    enterCarAnywhere();
    return;
  }
  hud.showToast('NO SAFE VALET SPACE NEARBY');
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
    if (character.state.pos.distanceTo(vehicle.state.pos) < 8.5) {
      enterCarAnywhere();
    } else {
      hud.showToast('CAR FAR AWAY · P → VALET DELIVERY');
    }
  }
}

// ─────────────────────────────────────────────────────────────
// Input reader
// ─────────────────────────────────────────────────────────────
function readInput() {
  let moveX = 0, moveY = 0;
  if (keys.has('KeyA') || keys.has('ArrowLeft'))  moveX -= 1;
  if (keys.has('KeyD') || keys.has('ArrowRight')) moveX += 1;
  if (keys.has('KeyW') || keys.has('ArrowUp'))    moveY += 1;
  if (keys.has('KeyS') || keys.has('ArrowDown'))  moveY -= 1;

  let throttle  = (keys.has('KeyW') || keys.has('ArrowUp'))   ? 1 : 0;
  let brake     = (keys.has('KeyS') || keys.has('ArrowDown'))  ? 1 : 0;
  let steer     = (keys.has('KeyD') || keys.has('ArrowRight') ? 1 : 0) - (keys.has('KeyA') || keys.has('ArrowLeft') ? 1 : 0);
  let handbrake = keys.has('Space');
  let sprint    = keys.has('ShiftLeft') || keys.has('ShiftRight');
  let strafe    = keys.has('KeyZ');

  // Gamepad
  if (padInput.active) {
    if (padInput.x) { moveX = padInput.x; steer = padInput.x; }
    if (padInput.y) moveY = padInput.y;
    if (padInput.throttle > 0.08) throttle = padInput.throttle;
    if (padInput.brake > 0.08) brake = padInput.brake;
    if (padInput.down[0]) handbrake = true;
    if (padInput.down[10]) sprint = true;
    game.autoFire = Boolean(padInput.down[5]);
  }

  const jp = jumpQueued;  jumpQueued  = false;
  const mp = meleeQueued; meleeQueued = false;
  return { moveX, moveY, throttle, brake, steer, handbrake, sprint, strafe, jumpPressed: jp, meleePressed: mp };
}

// ─────────────────────────────────────────────────────────────
// Event handler
// ─────────────────────────────────────────────────────────────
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
  } else if (type === 'step') {
    // footstep audio — only on hard surfaces, not sand
    if (val && Math.random() < 0.3) audio.playFootstep(character.state.surfaceType);
  } else if (type === 'melee') {
    audio.playMelee();
    // Melee hitbox 1.8m ahead
    const hitPos = new THREE.Vector3(
      character.state.pos.x + Math.sin(character.state.heading) * 1.8,
      character.state.pos.y + 0.8,
      character.state.pos.z + Math.cos(character.state.heading) * 1.8
    );
    const dir = new THREE.Vector3(Math.sin(character.state.heading), 0, Math.cos(character.state.heading));
    props.hitByRay(hitPos, dir);
    peds.peds.forEach((p) => {
      if (p.pos.distanceTo(hitPos) < 1.8) {
        p.state = 'panic'; p.panicTimer = 5;
      }
    });
    // Bump cars too
    for (const tc of traffic.cars) {
      if (tc.pos.distanceTo(hitPos) < 2.2) traffic.applyBump(tc, dir.x * 2, dir.z * 2);
    }
    if (game.wantedLevel < 3 && game.wantedCooldown <= 0) {
      game.wantedLevel = Math.min(3, game.wantedLevel + 1);
      game.wantedDecay = 14;
      hud.showToast(`ASSAULT · HEAT ${game.wantedLevel}`);
    }
  } else if (type === 'collision') {
    audio.playImpact(val / 20);
    if (val > 4) hud.showToast(`VEHICLE IMPACT · CONDITION ${vehicle.state.health}%`);
    if (val > 8 && game.wantedLevel < 5 && game.wantedCooldown <= 0) {
      game.wantedLevel = Math.min(5, game.wantedLevel + 1);
      game.wantedDecay = 12;
      hud.showToast(`HEAT LEVEL ${game.wantedLevel}`);
    }
    // Player takes damage from big crashes (vehicle mode)
    if (game.mode === 'vehicle' && val > 12) {
      applyPlayerDamage(Math.round(val * 0.6));
    }
  } else if (type === 'pedHit') {
    // Police hit player on foot
    applyPlayerDamage(val);
  }
}

// ─────────────────────────────────────────────────────────────
// Player damage / healing system
// ─────────────────────────────────────────────────────────────
function applyPlayerDamage(dmg) {
  if (dmg <= 0 || game.health <= 0) return;
  // Armor absorbs 60% of damage
  const armorAbsorb = Math.min(game.armor, Math.round(dmg * 0.6));
  game.armor -= armorAbsorb;
  const remaining = dmg - armorAbsorb;
  game.health = Math.max(0, game.health - remaining);
  game.damageFlash = 0.85;
  game.healCooldown = 8;  // 8s before passive regen kicks in

  if (game.health <= 0) {
    // Show WASTED screen
    const wastedEl = document.getElementById('wasted-screen');
    if (wastedEl) wastedEl.classList.remove('hidden');
    hud.showToast('WASTED — RESPAWNING…', 'coral');
    setTimeout(() => {
      game.health = 100;
      game.armor  = 50;
      game.wantedLevel = 0;
      game.cash = Math.max(0, game.cash - 500);
      character.state.pos.set(3.8, 0, 14);
      vehicle.state.pos.set(6.8, 0.04, 14);
      if (wastedEl) wastedEl.classList.add('hidden');
      hud.showToast('HOSPITAL · -$500', 'teal');
    }, 2800);
  } else if (game.health < 30) {
    hud.showToast(`LOW HEALTH: ${game.health}`, 'coral');
  }
}

window.addEventListener('resize', () => {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
  composer.setSize(window.innerWidth, window.innerHeight);
  bloomPass.setSize(window.innerWidth, window.innerHeight);
});

// ─────────────────────────────────────────────────────────────
// Main Loop
// ─────────────────────────────────────────────────────────────
let lastTime = performance.now();
let elapsed  = 0;
const updateCamera = createCameraRig(camera, game, character, vehicle, world, traffic);
let fpsTime = 0;
let fpsFrames = 0;
const frustum       = new THREE.Frustum();
const projScreenMatrix = new THREE.Matrix4();

function animate(now) {
  requestAnimationFrame(animate);
  const frameTime = Math.max(0, (now - lastTime) / 1000);
  const dt = Math.min(0.1, frameTime);
  lastTime = now;
  if (game.started && !game.paused) {
    const ratio = renderBudget.sample(frameTime);
    if (ratio !== null) {
      renderer.setPixelRatio(ratio); composer.setPixelRatio(ratio);
      bloomPass.enabled = QUALITY[profile.quality].bloom && ratio >= 1;
    }
  }
  if (interior.isOpen) {
    interiorPrompt.classList.add('hidden');
    interior.render(renderer, dt, keys); return;
  }

  padInput = readGamepad(navigator.getGamepads?.()[0], previousPad);
  previousPad = padInput.down;
  if (padInput.active) game.usingGamepad = true;
  if (game.started) {
    if (padInput.pressed(9) && !settingsOpen) hud.togglePhoneMenu();
    if (!game.paused) {
      if (padInput.pressed(3)) toggleVehicle();
      if (padInput.pressed(0) && game.mode === 'onfoot') jumpQueued = true;
      if (padInput.pressed(4) && game.mode === 'vehicle') {
        vehicle.repair();
        hud.showToast('CAR REPAIRED', 'teal');
      }
      game.camYaw -= padInput.lookX * dt * 2.4;
      game.camPitch = THREE.MathUtils.clamp(game.camPitch + padInput.lookY * dt * 1.5, 0.06, 0.65);
    }
  }
  fpsTime += frameTime;
  fpsFrames++;
  if (fpsTime >= 1) {
    document.getElementById('settings-performance').textContent =
      `Frame rate: ${Math.round(fpsFrames / fpsTime)} FPS · Quality: ${profile.quality}`;
    fpsTime = 0;
    fpsFrames = 0;
  }
  if (game.started && !game.paused) {
    checkpointTimer += dt;
    if (checkpointTimer >= 30) { checkpointTimer = 0; saveProgress(true); }
    saveTimer += dt;
    if (saveTimer >= 3) {
      saveTimer = 0;
      if (profile.cash !== game.cash) {
        profile.cash = game.cash;
        saveProfile(window.localStorage, profile);
      }
    }
  }

  if (!game.paused) {
    elapsed += dt;
    world.timeOfDay = (world.timeOfDay + dt * 0.012) % 24;   // 1 real min ≈ 1 game hour at this rate
  }

  const activePlayerPos = game.mode === 'vehicle' ? vehicle.state.pos : character.state.pos;
  if (world.isCity) world.atlasPlayer = activePlayerPos;
  world.update(game.paused ? 0 : dt, elapsed, activePlayerPos);
  if (autoWeather && game.started && !game.paused) {
    weatherTimer += dt;
    if (weatherTimer >= 120) {
      weatherTimer = 0;
      const sequence = { clear: 'damp', damp: 'rain', rain: 'fog', fog: 'smog', smog: 'clear' };
      setWeather(sequence[weather]);
    }
  }
  applyAtmosphere(scene, world, weather, game.paused ? 0 : dt);
  const nearPad = game.started && !game.paused ? pickups.pads.find(p =>
    Math.hypot(activePlayerPos.x - p.x, activePlayerPos.z - p.z) < 3 &&
    Math.abs(activePlayerPos.y - p.y) < 3) : null;
  interiorPrompt.classList.toggle('hidden', !nearPad);
  enterButton.hidden = game.mode !== 'onfoot';
  if (nearPad) enterButton.textContent = 'J · Enter ' + (nearPad.id === 'garage' ? 'showroom' : 'shop');

  // Thunder
  if (world.wetness > 0.78 && !game.paused) {
    game.thunderTimer -= dt;
    if (game.thunderTimer <= 0) {
      game.thunderTimer = 10 + Math.random() * 14;
      world.thunderFlash = 1.0;
      audio.playThunder();
    }
  }

  // Auto-headlights at night
  const nightFactor = world.nightFactor ?? 0;
  nightFill.intensity = nightFactor * 1.15;
  vehicle.setHeadlights(nightFactor > 0.25);

  // Frustum for culling
  camera.updateMatrixWorld();
  projScreenMatrix.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
  frustum.setFromProjectionMatrix(projScreenMatrix);

  const input = (game.started && !game.paused && game.health > 0)
    ? readInput()
    : { moveX:0, moveY:0, throttle:0, brake:0, steer:0, handbrake:false, sprint:false, strafe:false, jumpPressed:false, meleePressed:false };

  // ── Auto-fire (SMG hold) ────────────────────────────────────
  const currentWeapon = game.weapons[game.weaponIdx];
  const isAutoWeapon  = currentWeapon.name === 'COAST SMG';
  if (game.autoFire && isAutoWeapon && game.mode === 'onfoot' && game.started && !game.paused) {
    const nowSec = performance.now() / 1000;
    if (nowSec - game.lastAutoFire > 0.08) {
      game.lastAutoFire = nowSec;
      fireActiveWeapon();
    }
  }

  if (!game.paused) {
    traffic.update(dt, game.mode === 'onfoot' ? character.state.pos : null, vehicle.state.pos, vehicle.state.speed, frustum, vehicle.state);
    vehicle.update(dt, input, game.mode === 'vehicle', traffic, handleGameEvent);
    character.update(dt, input, game.camYaw, game.mode === 'onfoot', handleGameEvent, traffic);

    // Police — pass onHit callback so cops are shootable
    police.update(dt, game.wantedLevel, character.state.pos, vehicle.state.pos, game.mode === 'vehicle', (dmg) => {
      applyPlayerDamage(dmg);
    });

    peds.update(dt, character.state.pos, vehicle.state.pos, game.mode === 'vehicle', game.gunFired);
    props.update(dt, character.state.pos, vehicle.state.pos, vehicle.state.vel, game.mode === 'vehicle');
    weapons.update(dt);
    particles.update(dt, activePlayerPos, world.wetness, world);

    // Passive health regen (slow, only out of combat)
    if (game.healCooldown > 0) {
      game.healCooldown -= dt;
    } else if (game.health > 0 && game.health < 100) {
      game.health = Math.min(100, game.health + 2 * dt);
      if (Math.floor(game.health) % 10 === 0) game.healFlash = Math.min(game.healFlash + 0.05, 0.2);
    }

    // Screen flash decay
    game.damageFlash = Math.max(0, game.damageFlash - dt * 3);
    game.healFlash   = Math.max(0, game.healFlash   - dt * 2);

    // Wanted cooldown window
    game.wantedCooldown = Math.max(0, game.wantedCooldown - dt);

    pickups.update(dt, elapsed, activePlayerPos,
      (val) => { game.cash += val; audio.playCash(); hud.showToast(`CASH +$${val}`, 'teal'); },
      (pad) => {
        if (pad.id === 'garage' && game.cash >= pad.cost && vehicle.state.health < 100) {
          game.cash -= pad.cost; vehicle.repair(); audio.playCash(); hud.showToast('GARAGE REPAIR -$150', 'teal');
        } else if (pad.id === 'shop' && game.cash >= pad.cost && (game.armor < 100 || currentWeapon.reserve < currentWeapon.maxMag * 3)) {
          game.cash -= pad.cost;
          game.armor = 100;
          game.weapons.forEach((w) => { w.reserve = Math.min(w.reserve + w.maxMag * 2, w.maxMag * 4); });
          audio.playCash(); hud.showToast('ARMOR & AMMO RESUPPLIED -$200', 'teal');
        }
      },
      serviceRequested
    );
    serviceRequested = false;
  }
  game.gunFired = false;

  // Missions
  const missionState = !game.paused
    ? missions.update(dt, elapsed, activePlayerPos, game.wantedLevel, {
        onStep:     (n)  => hud.showToast(`CHECKPOINT · NEXT: ${n}`, 'teal'),
        onComplete: (r)  => {
          game.cash += r;
          if (activeMissionId && !profile.completed.includes(activeMissionId)) profile.completed.push(activeMissionId);
          profile.cash = game.cash;
          saveProfile(window.localStorage, profile);
          audio.playCash();
          hud.showToast(`MISSION COMPLETE +$${r}`, 'teal');
        },
        onFail:     ()   => hud.showToast('MISSION FAILED'),
      })
    : cachedMissionState;
  cachedMissionState = missionState;

  // Wanted decay
  if (game.wantedLevel > 0 && !game.paused) {
    game.wantedDecay -= dt;
    if (game.wantedDecay <= 0) {
      game.wantedLevel = Math.max(0, game.wantedLevel - 1);
      game.wantedDecay = game.wantedLevel > 2 ? 8 : 12;  // higher heat = faster decay requirement
    }
  }

  audio.setSiren(game.wantedLevel > 0 && game.started && !game.paused);
  audio.setTireScreech(game.mode === 'vehicle' && vehicle.state.drifting, dt);

  // Speed trap
  const speedZone = world.getSpeedZone(activePlayerPos.x, activePlayerPos.z);
  const mph = vehicle.state.speed * 2.237;
  if (game.mode === 'vehicle' && mph > speedZone.limit + 32 && game.wantedLevel === 0 && game.wantedCooldown <= 0) {
    game.wantedLevel = 1; game.wantedDecay = 10;
    hud.showToast('SPEED TRAP · HEAT 1');
  }

  // Waypoints
  const activeWp = world.waypoints[world.activeWaypointIndex];
  if (Math.hypot(activePlayerPos.x - activeWp.x, activePlayerPos.z - activeWp.z) < 6.5) {
    game.cash += 500; audio.playCash();
    const next = world.advanceWaypoint();
    hud.showToast(`ARRIVED +$500 · NEXT: ${next.name}`, 'teal');
  }

  audio.update(dt, game.mode === 'vehicle', vehicle.state.speed, vehicle.state.rpm, true);

  // ── Shadow frustum follows player ──────────────────────────
  if (world.sunLight) {
    const sd = world.wetUniforms.uSunDir.value;
    world.sunLight.position.set(activePlayerPos.x + sd.x * 140, sd.y * 140, activePlayerPos.z + sd.z * 140);
    world.sunLight.target.position.copy(activePlayerPos);
    world.sunLight.target.updateMatrixWorld();
  }

  updateCamera({ dt, elapsed, activePlayerPos, dragging, touchLook, padInput, recoil: weapons.getRecoil().kick });

  // Screen-space damage/heal vignette via CSS variable
  const vigR = Math.round(game.damageFlash * 180);
  const vigG = Math.round(game.healFlash   * 160);
  document.documentElement.style.setProperty('--vignette-r', `${vigR}`);
  document.documentElement.style.setProperty('--vignette-g', `${vigG}`);

  const nearbyCar = game.mode === 'onfoot' && character.state.pos.distanceTo(vehicle.state.pos) < 8.5;
  hud.update({
    pos:          activePlayerPos,
    heading:      game.mode === 'vehicle' ? vehicle.state.heading : character.state.heading,
    mode:         game.mode,
    surfaceType:  game.mode === 'vehicle' ? vehicle.state.surfaceType : character.state.surfaceType,
    speedZone,
    cash:         game.cash,
    weapon:       game.weapons[game.weaponIdx],
    wantedLevel:  game.wantedLevel,
    health:       game.mode === 'vehicle' ? vehicle.state.health : Math.round(game.health),   // FIX: real player health
    armor:        game.armor,
    stamina:      character.state.stamina,
    vehicle,
    character,
    trafficCars:  traffic.cars,
    activeWaypoint: activeWp,
    radio:        audio.getStation(),
    usingGamepad: game.usingGamepad,
    nearbyCar,
    copPositions: police.getCopPositions(),
    missionState,
    dayNightLabel: world.dayNightLabel,    // FIX: was missing — now HUD shows correct time-of-day label
    damageFlash:  game.damageFlash,
  });

  composer.render();
}

requestAnimationFrame(animate);
