import * as THREE from 'three';
import { getRoadRoute } from '../game-services.js';
/**
 * Vice Lahore — Senior UI/UX Reactive HUD Controller
 * - Top-Center: Live heading compass tape with waypoint marker & distance readout
 * - Top-Left: Highway speed sign, ZONE // TIME, Gulberg coordinates, clickable weather/camera chips
 * - Top-Right: Animated cash readout, clickable weapon swapper, angled HEAT threat pips
 * - Bottom-Left: Chamfered tactical radar with corner reticle, street markers, elevation, segmented vitals
 * - Bottom-Right: Radial SVG arc tachometer, top-down car damage wireframe, FSM state pill, clickable actions, radio
 */
export function createHudController(world, handlers = {}) {
  const el = {
    root: document.getElementById('hud-root'),
    compassTrack: document.getElementById('compass-track'),
    compassWpPin: document.getElementById('compass-wp-pin'),
    compassBearing: document.getElementById('compass-bearing'),
    compassWpLabel: document.getElementById('compass-wp-label'),
    compassWpDist: document.getElementById('compass-wp-dist'),
    zoneTime: document.getElementById('hud-zone-time'),
    coordinates: document.querySelector('.loc-coords'),
    speedLimit: document.getElementById('hud-speed-limit'),
    surfaceChip: document.getElementById('hud-surface-chip'),
    weatherChip: document.getElementById('hud-weather-chip'),
    timePhase: document.getElementById('hud-time-phase'),
    missionBanner: document.getElementById('mission-banner'),
    missionTitle: document.getElementById('mission-title'),
    missionObj: document.getElementById('mission-obj'),
    missionTimer: document.getElementById('mission-timer'),
    lensRain: document.getElementById('lens-rain'),
    phoneMenu: document.getElementById('phone-menu'),
    cashRow: document.getElementById('hud-cash-row'),
    cash: document.getElementById('hud-cash'),
    weaponName: document.getElementById('hud-weapon-name'),
    ammoMag: document.getElementById('hud-ammo-mag'),
    ammoRes: document.getElementById('hud-ammo-res'),
    wantedPips: Array.from(document.querySelectorAll('#hud-wanted .pip')),
    minimap: document.getElementById('minimap-canvas'),
    elevVal: document.getElementById('radar-elev-val'),
    elevArrow: document.getElementById('radar-elev-arrow'),
    barHealth: document.getElementById('bar-health'),
    barArmor: document.getElementById('bar-armor'),
    barStamina: document.getElementById('bar-stamina'),
    valHealth: document.getElementById('val-health'),
    valArmor: document.getElementById('val-armor'),
    valStamina: document.getElementById('val-stamina'),
    driftBadge: document.getElementById('hud-drift-badge'),
    driftPts: document.getElementById('hud-drift-pts'),
    fsmLabel: document.getElementById('hud-fsm-label'),
    speedo: document.getElementById('hud-speedo'),
    speedVal: document.getElementById('hud-speed-val'),
    gear: document.getElementById('hud-gear'),
    rpmArc: document.getElementById('hud-rpm-arc'),
    gripVal: document.getElementById('hud-grip-val'),
    wireZones: {
      front: document.getElementById('wire-front'),
      rear: document.getElementById('wire-rear'),
      left: document.getElementById('wire-left'),
      right: document.getElementById('wire-right'),
    },
    prompts: document.getElementById('hud-prompts'),
    radioStation: document.getElementById('hud-radio-station'),
    radioTrack: document.getElementById('hud-radio-track'),
    eq: document.getElementById('hud-eq'),
    cutsceneHint: document.getElementById('hud-cutscene-hint'),
    speedLines: document.getElementById('speed-lines'),
    toastFeed: document.getElementById('toast-feed'),
    controlsDrawer: document.getElementById('controls-drawer'),
  };

  // Build repeating 360° compass tape ticks (every 15°) for seamless wrap-around
  const TICK_PX = 44;
  const LABELS = {};
  for (let d = 0; d < 360; d += 15) {
    if (d === 0) LABELS[d] = 'N';
    else if (d === 45) LABELS[d] = 'NE';
    else if (d === 90) LABELS[d] = 'E';
    else if (d === 135) LABELS[d] = 'SE';
    else if (d === 180) LABELS[d] = 'S';
    else if (d === 225) LABELS[d] = 'SW';
    else if (d === 270) LABELS[d] = 'W';
    else if (d === 315) LABELS[d] = 'NW';
    else LABELS[d] = String(d);
  }
  const tickAngles = [];
  for (let rep = -1; rep <= 1; rep++) {
    for (let d = 0; d < 360; d += 15) {
      const span = document.createElement('span');
      span.className = 'compass-tick';
      if (d === 0) span.classList.add('cardinal', 'north');
      else if (d % 90 === 0) span.classList.add('cardinal');
      span.textContent = LABELS[d];
      el.compassTrack.appendChild(span);
      tickAngles.push(d + rep * 360);
    }
  }
  // Total 72 ticks; index 24 is 0° N of the middle cycle
  const BASE_OFFSET_PX = (24 + 0.5) * TICK_PX;

  // Bind clickable HUD micro-buttons cleanly
  document.getElementById('btn-weather-chip')?.addEventListener('click', () => handlers.onPromptAction?.('weather'));
  document.getElementById('btn-time-chip')?.addEventListener('click', () => handlers.onPromptAction?.('time'));
  document.getElementById('btn-cutscene-chip')?.addEventListener('click', () => handlers.onPromptAction?.('cutscene'));
  document.getElementById('btn-weapon-swap')?.addEventListener('click', () => handlers.onPromptAction?.('weapon'));
  document.getElementById('btn-radio-cycle')?.addEventListener('click', () => handlers.onPromptAction?.('radio'));
  document.getElementById('btn-help-toggle')?.addEventListener('click', () => el.controlsDrawer?.classList.toggle('hidden'));
  document.getElementById('btn-help-close')?.addEventListener('click', () => el.controlsDrawer?.classList.add('hidden'));
  document.getElementById('btn-phone-toggle')?.addEventListener('click', () => togglePhoneMenu());
  document.getElementById('btn-phone-close')?.addEventListener('click', () => setPhoneOpen(false));
  // Support both old .phone-app-btn and new .mission-btn selectors
  document.querySelectorAll('.phone-app-btn[data-mission], .mission-btn[data-mission], .phone-btn[data-mission]').forEach((btn) => {
    btn.addEventListener('click', () => {
      handlers.onPromptAction?.('mission', btn.dataset.mission);
      setPhoneOpen(false);
    });
  });
  document.getElementById('btn-phone-mechanic')?.addEventListener('click', () => {
    handlers.onPromptAction?.('mechanic');
    setPhoneOpen(false);
  });
  document.getElementById('btn-phone-bribe')?.addEventListener('click', () => {
    handlers.onPromptAction?.('bribe');
    setPhoneOpen(false);
  });
  document.getElementById('btn-phone-summon')?.addEventListener('click', () => {
    handlers.onPromptAction?.('summonCar');
    setPhoneOpen(false);
  });

  const mapCtx = el.minimap.getContext('2d');
  let lastPromptSig = '';
  let lastCash = 0;
  let routeCache = null;
  let lastMinimapDraw = -Infinity;
  let minimapZoom = 1.08; // scroll-to-zoom

  // Minimap scroll zoom
  if (el.minimap) {
    el.minimap.parentElement?.addEventListener('wheel', (e) => {
      e.preventDefault();
      minimapZoom = THREE.MathUtils.clamp(minimapZoom - e.deltaY * 0.001, 0.4, 2.8);
    }, { passive: false });
  }

  function formatTime(hoursFloat) {
    const wrapped = ((hoursFloat % 24) + 24) % 24;
    const h = Math.floor(wrapped);
    const m = Math.floor((wrapped - h) * 60);
    return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
  }

  function showToast(text, tone = 'coral') {
    const div = document.createElement('div');
    div.className = `toast ${tone === 'teal' ? 'teal' : ''}`;
    div.textContent = text;
    el.toastFeed.appendChild(div);
    setTimeout(() => div.remove(), 2550);
  }

  function setCutscene(active) {
    document.body.classList.toggle('cutscene', active);
    el.root.setAttribute('data-cutscene', active ? 'true' : 'false');
    el.cutsceneHint.classList.toggle('hidden', !active);
    if (active) el.controlsDrawer?.classList.add('hidden');
  }

  function toggleControlsDrawer() {
    el.controlsDrawer?.classList.toggle('hidden');
  }

  function setPhoneOpen(open) {
    el.phoneMenu?.classList.toggle('hidden', !open);
    handlers.onPhoneChange?.(open);
    return open;
  }

  function togglePhoneMenu(force) {
    return setPhoneOpen(typeof force === 'boolean' ? force : el.phoneMenu?.classList.contains('hidden'));
  }

  function headingToBearingDeg(headingRad) {
    // In world space: PI = North (-Z), 0 = South (+Z), PI/2 = East (+X), -PI/2 = West (-X)
    // Convert so North=0°, East=90°, South=180°, West=270°
    let deg = ((Math.PI - headingRad) * 180) / Math.PI;
    deg = ((deg % 360) + 360) % 360;
    return deg;
  }

  function updateCompass(pos, headingRad, wp) {
    const bearing = headingToBearingDeg(headingRad);
    const px = -BASE_OFFSET_PX - (bearing / 15) * TICK_PX;
    el.compassTrack.style.transform = `translateX(${px.toFixed(1)}px)`;

    const card = bearing < 22.5 || bearing >= 337.5 ? 'N'
      : bearing < 67.5 ? 'NE'
      : bearing < 112.5 ? 'E'
      : bearing < 157.5 ? 'SE'
      : bearing < 202.5 ? 'S'
      : bearing < 247.5 ? 'SW'
      : bearing < 292.5 ? 'W' : 'NW';
    el.compassBearing.textContent = `${String(Math.round(bearing)).padStart(3, '0')}° ${card}`;

    if (wp) {
      const dx = wp.x - pos.x;
      const dz = wp.z - pos.z;
      const dist = Math.round(Math.hypot(dx, dz));
      el.compassWpLabel.textContent = wp.name;
      el.compassWpDist.textContent = `${dist}m`;

      // Compute relative angle to waypoint for the sliding pin
      let wpBearing = (Math.atan2(dx, -dz) * 180) / Math.PI;
      wpBearing = ((wpBearing % 360) + 360) % 360;
      let delta = wpBearing - bearing;
      while (delta > 180) delta -= 360;
      while (delta < -180) delta += 360;
      const clampedPx = Math.max(-135, Math.min(135, (delta / 15) * TICK_PX));
      el.compassWpPin.style.transform = `translateX(calc(-50% + ${clampedPx.toFixed(1)}px)) rotate(45deg)`;
    }
  }

  function renderMinimap(playerPos, heading, vehiclePos, trafficCars, activeWaypoint, inVehicle, copPositions = [], missionTarget = null) {
    const now = performance.now();
    if (now - lastMinimapDraw < 80) return;
    lastMinimapDraw = now;
    const ctx = mapCtx;
    const W = el.minimap.width;
    const H = el.minimap.height;
    const CX = W / 2;
    const CY = H / 2;
    const scale = world.isCity ? minimapZoom * 0.65 : minimapZoom;

    ctx.clearRect(0, 0, W, H);
    ctx.fillStyle = '#0F151E';
    ctx.fillRect(0, 0, W, H);

    ctx.save();
    ctx.translate(CX, CY);

    const wx = (x) => (x - playerPos.x) * scale;
    const wz = (z) => (z - playerPos.z) * scale;

    if (world.isCity) {
      ctx.fillStyle = '#27382f'; ctx.fillRect(-CX, -CY, W, H);
      const nearbyBoxes = world.getCollidersNear?.(playerPos.x, playerPos.z, Math.max(W, H) / scale) || world.colliders;
      for (const box of nearbyBoxes) {
        ctx.fillStyle = '#46515a';
        ctx.fillRect(wx(box.minX), wz(box.minZ), (box.maxX - box.minX) * scale, (box.maxZ - box.minZ) * scale);
      }
      const roads = world.map.nearby(playerPos.x, playerPos.z, Math.max(W, H) / scale);
      for (const s of roads) {
        ctx.beginPath(); ctx.moveTo(wx(s.a.x), wz(s.a.z)); ctx.lineTo(wx(s.b.x), wz(s.b.z));
        ctx.strokeStyle = s.kind === 'motorway' || s.kind === 'trunk' ? '#c3a976' : '#82909a';
        ctx.lineWidth = Math.max(2, s.width * scale); ctx.stroke();
      }
      if (activeWaypoint && world.showRoute !== false) {
        if (!routeCache || routeCache.target !== activeWaypoint ||
            Math.hypot(routeCache.x - playerPos.x, routeCache.z - playerPos.z) > 150) {
          routeCache = { x: playerPos.x, z: playerPos.z, target: activeWaypoint,
            points: world.map.route(playerPos, activeWaypoint) };
        }
        ctx.beginPath();
        routeCache.points.forEach((p, i) => i ? ctx.lineTo(wx(p.x), wz(p.z)) : ctx.moveTo(wx(p.x), wz(p.z)));
        ctx.strokeStyle = '#ff806e'; ctx.lineWidth = 3; ctx.stroke();
      }
      for (const c of trafficCars) {
        if (c.from === -1) continue;
        ctx.fillStyle = '#e0ebef'; ctx.fillRect(wx(c.pos.x) - 2, wz(c.pos.z) - 2, 4, 4);
      }
      for (const c of copPositions) {
        ctx.fillStyle = '#ff5c62'; ctx.fillRect(wx(c.x) - 3, wz(c.z) - 3, 6, 6);
      }
      for (const p of [activeWaypoint, missionTarget]) if (p) {
        ctx.beginPath(); ctx.arc(wx(p.x), wz(p.z), 5, 0, Math.PI * 2);
        ctx.fillStyle = '#ff806e'; ctx.fill();
      }
      if (!inVehicle && vehiclePos) {
        ctx.fillStyle = '#3ce3ce'; ctx.fillRect(wx(vehiclePos.x) - 3, wz(vehiclePos.z) - 3, 6, 6);
      }
      ctx.save(); ctx.rotate(Math.PI - heading); ctx.beginPath();
      ctx.moveTo(0, -9); ctx.lineTo(6, 6); ctx.lineTo(0, 3); ctx.lineTo(-6, 6); ctx.closePath();
      ctx.fillStyle = '#fff'; ctx.fill(); ctx.restore(); ctx.restore();
      return;
    }

    // Lahore Canal water band (vibrant teal-blue!)
    ctx.fillStyle = '#12495C';
    ctx.fillRect(wx(-280), wz(-260), 228 * scale, 520 * scale);

    // Canal bank grass strip
    ctx.fillStyle = '#1D473B';
    ctx.fillRect(wx(-52), wz(-260), 24 * scale, 520 * scale);

    // Subtle elevation grid lines
    ctx.strokeStyle = 'rgba(255,255,255,0.05)';
    ctx.lineWidth = 1;
    for (let gx = -80; gx <= 160; gx += 24) {
      ctx.beginPath();
      ctx.moveTo(wx(gx), wz(-200));
      ctx.lineTo(wx(gx), wz(200));
      ctx.stroke();
    }

    // Road network
    world.roadSegmentsForMap.forEach((seg) => {
      if (seg.isOverpass) {
        ctx.fillStyle = 'rgba(60, 227, 206, 0.55)';
      } else {
        ctx.fillStyle = seg.isMain ? '#3D4859' : '#2E3847';
      }
      ctx.fillRect(
        wx(seg.x - seg.w / 2),
        wz(seg.z - seg.h / 2),
        seg.w * scale,
        seg.h * scale
      );
    });

    // Iconic Liberty Chowk roundabout ring
    ctx.strokeStyle = '#FF7B72';
    ctx.lineWidth = 2.2;
    ctx.beginPath();
    ctx.arc(wx(0), wz(-84), 6.5, 0, Math.PI * 2);
    ctx.stroke();

    // Iconic Gaddafi Stadium bowl outline
    ctx.strokeStyle = '#FFCA5C';
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.arc(wx(-44), wz(42), 16 * scale * 0.72, 0, Math.PI * 2);
    ctx.stroke();

    // Active GPS route spline to waypoint
    if (activeWaypoint) {
      ctx.strokeStyle = '#FF7B72';
      ctx.lineWidth = 4.2;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.beginPath();
      if (world.showRoute !== false) {
        if (!routeCache || routeCache.target !== activeWaypoint ||
            Math.hypot(routeCache.x - playerPos.x, routeCache.z - playerPos.z) > 2) {
          routeCache = { x: playerPos.x, z: playerPos.z, target: activeWaypoint,
            points: getRoadRoute(playerPos, activeWaypoint) };
        }
        const route = routeCache.points;
        ctx.moveTo(wx(route[0].x), wz(route[0].z));
        for (const p of route.slice(1)) ctx.lineTo(wx(p.x), wz(p.z));
        ctx.stroke();
      }

      ctx.fillStyle = '#FF7B72';
      ctx.beginPath();
      ctx.arc(wx(activeWaypoint.x), wz(activeWaypoint.z), 6, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#10141C';
      ctx.lineWidth = 2;
      ctx.stroke();
    }

    // AI traffic blips
    ctx.fillStyle = 'rgba(240, 246, 255, 0.72)';
    for (const c of trafficCars) {
      const mx = wx(c.pos.x);
      const mz = wz(c.pos.z);
      if (Math.hypot(mx, mz) > W * 0.65) continue;
      ctx.beginPath();
      ctx.arc(mx, mz, 2.6, 0, Math.PI * 2);
      ctx.fill();
    }

    // Police cop blips (alternating red/blue!)
    if (copPositions.length > 0) {
      const copCol = Math.floor(performance.now() / 220) % 2 === 0 ? '#FF4444' : '#3A86FF';
      ctx.fillStyle = copCol;
      for (const cp of copPositions) {
        ctx.beginPath();
        ctx.arc(wx(cp.x), wz(cp.z), 4.2, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    // Active Mission Checkpoint blip
    if (missionTarget) {
      ctx.strokeStyle = '#3CE3CE';
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.arc(wx(missionTarget.x), wz(missionTarget.z), 7.5, 0, Math.PI * 2);
      ctx.stroke();
    }

    // Parked GT car marker when on foot
    if (!inVehicle && vehiclePos) {
      ctx.fillStyle = '#3CE3CE';
      ctx.fillRect(wx(vehiclePos.x) - 4.5, wz(vehiclePos.z) - 4.5, 9, 9);
      ctx.strokeStyle = '#10141C';
      ctx.lineWidth = 1.6;
      ctx.strokeRect(wx(vehiclePos.x) - 4.5, wz(vehiclePos.z) - 4.5, 9, 9);
    }

    // Player chevron
    ctx.save();
    ctx.rotate(Math.PI - heading);
    ctx.fillStyle = '#FFFFFF';
    ctx.beginPath();
    ctx.moveTo(0, -9);
    ctx.lineTo(6.2, 6.5);
    ctx.lineTo(0, 3.2);
    ctx.lineTo(-6.2, 6.5);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = '#10141C';
    ctx.lineWidth = 1.8;
    ctx.stroke();
    ctx.restore();

    ctx.restore();
  }

  function updatePrompts(list, usingGamepad) {
    const sig = list.map((p) => `${p.k}:${p.label}:${p.hi ? 1 : 0}:${p.action || ''}`).join('|') + (usingGamepad ? 'G' : 'K');
    if (sig === lastPromptSig) return;
    lastPromptSig = sig;
    el.prompts.innerHTML = '';
    list.forEach((p) => {
      const pill = document.createElement(p.action ? 'button' : 'div');
      if (p.action) {
        pill.type = 'button';
        pill.addEventListener('click', () => handlers.onPromptAction?.(p.action));
      }
      pill.className = `prompt-pill ${p.hi ? 'highlight' : ''}`;
      const glyph = document.createElement('span');
      glyph.className = `prompt-glyph ${usingGamepad ? 'pad' : ''}`;
      glyph.textContent = usingGamepad && p.pad ? p.pad : p.k;
      const lbl = document.createElement('span');
      lbl.textContent = p.label;
      pill.appendChild(glyph);
      pill.appendChild(lbl);
      el.prompts.appendChild(pill);
    });
  }

  function update(data) {
    const {
      pos, heading, mode, surfaceType, speedZone, cash, weapon, wantedLevel,
      health, armor, stamina, vehicle, character, trafficCars, activeWaypoint,
      radio, usingGamepad, nearbyCar, dayNightLabel, copPositions = [], missionState = null,
    } = data;

    el.root.setAttribute('data-mode', mode);
    if (el.timePhase && world.dayNightLabel) {
      el.timePhase.textContent = world.dayNightLabel;
    }
    if (el.lensRain) {
      el.lensRain.style.opacity = world.showRainOverlay !== false && world.wetness > 0.72 ? String(((world.wetness - 0.72) / 0.28) * 0.75) : '0';
    }
    if (el.missionBanner) {
      el.missionBanner.classList.toggle('hidden', !missionState);
      if (missionState) {
        el.missionTitle.textContent = missionState.title;
        el.missionObj.textContent = missionState.objective;
        el.missionTimer.textContent = `${missionState.timeLeft}s`;
      }
    }

    // Compass
    updateCompass(pos, heading, activeWaypoint);

    // Top-left location / time / speed sign / weather — include day phase label
    el.zoneTime.textContent = `${speedZone.name} // ${formatTime(world.timeOfDay)} · ${dayNightLabel || 'GOLDEN HOUR'}`;
    if (world.isCity) {
      const coords = el.coordinates;
      const { origin, scaleX } = world.map.data;
      const lat = origin.lat - pos.z / 111320, lon = origin.lon + pos.x / scaleX;
      const district = world.map.districts.reduce((a, b) =>
        Math.hypot(b.center.x - pos.x, b.center.z - pos.z) < Math.hypot(a.center.x - pos.x, a.center.z - pos.z) ? b : a);
      if (coords) coords.textContent = `${lat.toFixed(4)}°N · ${lon.toFixed(4)}°E · ${district.name.toUpperCase()}`;
    }
    el.speedLimit.textContent = String(speedZone.limit);
    const surfLabel = surfaceType === 'wet'
      ? 'WET ASPHALT'
      : surfaceType === 'gravel'
        ? 'GRAVEL'
        : surfaceType === 'sand'
          ? 'CANAL BANK'
          : surfaceType === 'concrete'
            ? (world.isCity ? 'CITY WALK' : 'GULBERG WALK')
            : 'DRY ASPHALT';
    el.surfaceChip.textContent = surfLabel;
    el.weatherChip.textContent = world.wetnessModes[world.wetnessModeIndex].label;
    // Update time-of-day phase chip
    if (el.timePhase) el.timePhase.textContent = (dayNightLabel || world.dayNightLabel || 'GOLDEN').split(' ')[0];

    // Top-right cash with pop feedback on gain
    if (cash !== lastCash) {
      el.cash.textContent = cash.toLocaleString('en-US');
      if (lastCash > 0 && cash > lastCash) {
        el.cashRow.classList.remove('pop');
        void el.cashRow.offsetWidth;
        el.cashRow.classList.add('pop');
        setTimeout(() => el.cashRow.classList.remove('pop'), 300);
      }
      lastCash = cash;
    }
    // Update phone clock too
    const phoneClock = document.getElementById('phone-clock');
    if (phoneClock) phoneClock.textContent = formatTime(world.timeOfDay);
    el.weaponName.textContent = weapon.name;
    el.ammoMag.textContent = String(weapon.mag);
    el.ammoRes.textContent = String(weapon.reserve);
    el.wantedPips.forEach((pip, i) => pip.classList.toggle('active', i < wantedLevel));

    // Bottom-left vitals & elevation
    const hp = Math.round(Math.max(0, Math.min(100, health)));
    const ar = Math.round(Math.max(0, Math.min(100, armor)));
    const st = Math.round(Math.max(0, Math.min(100, stamina)));
    el.barHealth.style.width = `${hp}%`;
    el.barArmor.style.width  = `${ar}%`;
    el.barStamina.style.width = `${st}%`;
    el.valHealth.textContent  = String(hp);
    el.valArmor.textContent   = String(ar);
    el.valStamina.textContent = String(st);
    // Low health pulse effect on body
    document.body.classList.toggle('low-health', hp > 0 && hp < 30);

    const elevM = Math.max(0, Math.round(pos.y * 1.4));
    el.elevVal.textContent = `${elevM}m`;
    el.elevArrow.textContent = pos.y > 0.8 ? '▲' : pos.y < -0.25 ? '▼' : '●';

    renderMinimap(pos, heading, vehicle.state.pos, trafficCars, activeWaypoint, mode === 'vehicle', copPositions, missionState?.target || null);

    // Bottom-right: Vehicle SVG radial tachometer & wireframe damage
    const inCar = mode === 'vehicle';
    el.speedo.classList.toggle('hidden', !inCar);
    if (inCar) {
      const mph = Math.round(vehicle.state.speed * 2.237);
      el.speedVal.textContent = String(mph);
      el.gear.textContent = vehicle.state.gear;

      // SVG arc length ≈ 200
      const arcTotal = 200;
      const offset = arcTotal * (1 - Math.max(0.06, Math.min(1, vehicle.state.rpm)));
      el.rpmArc.style.strokeDashoffset = offset.toFixed(1);

      const gripPct = Math.round(vehicle.state.gripMultiplier * 100);
      el.gripVal.textContent = `${gripPct}%`;
      el.gripVal.style.color = gripPct < 60 ? '#FF7B72' : gripPct < 80 ? '#FFCA5C' : '#3CE3CE';

      // Top-down wireframe damage color per zone
      ['front', 'rear', 'left', 'right'].forEach((zone) => {
        const d = vehicle.state.damage[zone] ?? 0;
        const rect = el.wireZones[zone];
        if (!rect) return;
        rect.setAttribute('fill', d > 0.6 ? '#FF5555' : d > 0.25 ? '#FFCA5C' : '#3CE3CE');
      });

      const showDrift = vehicle.state.drifting && vehicle.state.driftBank > 10;
      el.driftBadge.classList.toggle('hidden', !showDrift);
      if (showDrift) {
        el.driftPts.textContent = `+${Math.round(vehicle.state.driftBank)}`;
      }
      el.speedLines.style.opacity = mph > 62 ? String(Math.min(1, (mph - 62) / 42)) : '0';
    } else {
      el.driftBadge.classList.add('hidden');
      el.fsmLabel.textContent = character.state.fsm;
      el.speedLines.style.opacity = character.state.sprinting ? '0.28' : '0';
    }

    // Context-sensitive clickable action dock
    const prompts = [];
    if (inCar) {
      prompts.push({ k: 'SPACE', pad: 'RB', label: 'DRIFT', hi: vehicle.state.drifting });
      prompts.push({ k: 'F', pad: 'Y', label: 'EXIT CAR', action: 'toggleVehicle', hi: true });
      const totalDmg = Object.values(vehicle.state.damage).reduce((a, b) => a + b, 0);
      if (totalDmg > 0.35) prompts.push({ k: 'R', pad: 'LB', label: 'REPAIR CAR', action: 'repair', hi: true });
    } else {
      if (character.state.canVault) {
        prompts.push({ k: 'SPACE', pad: 'A', label: 'VAULT', hi: true });
      }
      if (nearbyCar) {
        prompts.push({ k: 'F', pad: 'Y', label: 'SIT IN CAR & DRIVE', action: 'toggleVehicle', hi: true });
      } else {
        prompts.push({ k: 'F', pad: 'Y', label: 'SUMMON CAR', action: 'summonCar', hi: false });
      }
    }
    updatePrompts(prompts, usingGamepad);

    // Interactive radio deck
    el.radioStation.textContent = radio.name;
    el.radioTrack.textContent = radio.track;
    el.eq.setAttribute('data-playing', radio.playing ? 'true' : 'false');
  }

  return { update, showToast, setCutscene, toggleControlsDrawer, togglePhoneMenu };
}
