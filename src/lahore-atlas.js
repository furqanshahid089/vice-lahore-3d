import './lahore-atlas.css';

export function createLahoreAtlas(world, { onOpenChange, onTravel, onNavigate }) {
  const panel = document.createElement('section');
  panel.className = 'atlas-panel hidden';
  panel.setAttribute('aria-label', 'Lahore city map');
  panel.innerHTML = `<div class="atlas-card">
    <header><div><small>VICE LAHORE</small><h2>City map</h2></div>
      <button type="button" data-close aria-label="Close city map">×</button></header>
    <div class="atlas-body"><canvas width="900" height="560" aria-label="Interactive Lahore road map"></canvas>
      <aside><label>District or landmark<select data-district></select></label>
        <p data-description></p>
        <button type="button" data-route>Set GPS route</button>
        <button type="button" data-travel>Travel here</button>
        <div class="atlas-zoom"><button type="button" data-minus>−</button><button type="button" data-plus>+</button></div>
        <p>Drag to pan. Scroll or use + and − to zoom. Select a road to choose another destination.</p>
      </aside></div>
    <footer>Major roads © <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap contributors</a> · ODbL · Local streets and buildings are partly procedural.</footer>
  </div>`;
  document.body.append(panel);
  const button = document.createElement('button');
  button.type = 'button'; button.className = 'atlas-shortcut'; button.textContent = 'LAHORE MAP · L';
  document.getElementById('btn-settings').insertAdjacentElement('afterend', button);
  const canvas = panel.querySelector('canvas'), ctx = canvas.getContext('2d');
  const select = panel.querySelector('[data-district]'), description = panel.querySelector('[data-description]');
  const districts = [...world.map.districts];
  districts.forEach((d, i) => { const opt = document.createElement('option'); opt.value = String(i); opt.textContent = d.name; select.append(opt); });
  let selected = districts[0], selectedIndex = 0, open = false;
  const b = world.bounds, width = b.maxX - b.minX, height = b.maxZ - b.minZ;
  const baseScale = Math.min((canvas.width - 40) / width, (canvas.height - 40) / height);
  let scale = baseScale, cx = (b.minX + b.maxX) / 2, cz = (b.minZ + b.maxZ) / 2;
  let drag = null;
  const sx = x => (x - cx) * scale + canvas.width / 2;
  const sz = z => (z - cz) * scale + canvas.height / 2;
  function describe() {
    description.textContent = selectedIndex < 0 ? 'Selected road' :
      `${selected.lat.toFixed(4)}°, ${selected.lon.toFixed(4)}° · nearest connected road ${Math.round(selected.distanceToRoad)} m away`;
  }
  function draw() {
    ctx.fillStyle = '#14202a'; ctx.fillRect(0, 0, canvas.width, canvas.height);
    for (const kind of ['local', 'residential', 'unclassified', 'tertiary', 'secondary', 'primary', 'trunk', 'motorway']) {
      ctx.beginPath();
      for (const s of world.map.segments) if (s.kind === kind) {
        ctx.moveTo(sx(s.a.x), sz(s.a.z)); ctx.lineTo(sx(s.b.x), sz(s.b.z));
      }
      ctx.strokeStyle = { local: '#354852', residential: '#465862', unclassified: '#465862', tertiary: '#607582', secondary: '#758493', primary: '#8795a0', trunk: '#b9a377', motorway: '#e5bf72' }[kind];
      ctx.lineWidth = { local: 0.6, residential: 0.7, unclassified: 0.7, tertiary: 0.8, secondary: 1, primary: 1.2, trunk: 1.7, motorway: 2 }[kind]; ctx.stroke();
    }
    for (const d of districts) {
      ctx.beginPath(); ctx.arc(sx(d.x), sz(d.z), d === selected ? 5 : 2.7, 0, Math.PI * 2);
      ctx.fillStyle = d === selected ? '#ff806e' : '#52d8c3'; ctx.fill();
    }
    if (selectedIndex < 0) {
      ctx.beginPath(); ctx.arc(sx(selected.x), sz(selected.z), 5, 0, Math.PI * 2); ctx.fillStyle = '#ff806e'; ctx.fill();
    }
    ctx.fillStyle = '#fff'; ctx.font = 'bold 13px sans-serif';
    ctx.fillText(selected.name, sx(selected.x) + 8, sz(selected.z) - 8);
    ctx.fillText('N ↑', 14, 22);
    const pos = world.atlasPlayer;
    if (pos) { ctx.beginPath(); ctx.arc(sx(pos.x), sz(pos.z), 5, 0, Math.PI * 2); ctx.fillStyle = '#fff'; ctx.fill(); }
  }
  function setOpen(value) {
    open = value; panel.classList.toggle('hidden', !value); onOpenChange(value);
    if (value) { describe(); draw(); }
  }
  function choose(i) {
    selectedIndex = i; selected = districts[i]; select.value = String(i);
    cx = selected.x; cz = selected.z; describe(); draw();
  }
  button.addEventListener('click', () => setOpen(true));
  panel.querySelector('[data-close]').addEventListener('click', () => setOpen(false));
  select.addEventListener('change', () => choose(Number(select.value)));
  panel.querySelector('[data-route]').addEventListener('click', () => { onNavigate(selected, selectedIndex); setOpen(false); });
  panel.querySelector('[data-travel]').addEventListener('click', () => { onTravel(selected); setOpen(false); });
  function zoom(factor) { scale = Math.max(baseScale, Math.min(baseScale * 16, scale * factor)); draw(); }
  panel.querySelector('[data-plus]').addEventListener('click', () => zoom(1.6));
  panel.querySelector('[data-minus]').addEventListener('click', () => zoom(1 / 1.6));
  canvas.addEventListener('wheel', e => { e.preventDefault(); zoom(e.deltaY < 0 ? 1.25 : 0.8); }, { passive: false });
  const point = e => {
    const r = canvas.getBoundingClientRect();
    return { x: (e.clientX - r.left) * canvas.width / r.width, y: (e.clientY - r.top) * canvas.height / r.height };
  };
  canvas.addEventListener('pointerdown', e => { drag = { start: point(e), cx, cz }; canvas.setPointerCapture(e.pointerId); });
  canvas.addEventListener('pointermove', e => {
    if (!drag) return; const p = point(e);
    cx = drag.cx - (p.x - drag.start.x) / scale; cz = drag.cz - (p.y - drag.start.y) / scale; draw();
  });
  canvas.addEventListener('pointerup', e => {
    if (!drag) return;
    const p = point(e), moved = Math.hypot(p.x - drag.start.x, p.y - drag.start.y); drag = null;
    if (moved > 5) return;
    let best = -1, distance = 15;
    districts.forEach((d, i) => { const n = Math.hypot(sx(d.x) - p.x, sz(d.z) - p.y); if (n < distance) { best = i; distance = n; } });
    if (best >= 0) { choose(best); return; }
    const road = world.map.nearest({ x: cx + (p.x - canvas.width / 2) / scale, z: cz + (p.y - canvas.height / 2) / scale }, true);
    if (road) {
      selectedIndex = -1; selected = { x: road.x, z: road.z, name: road.segment.name || 'Selected road' };
      select.selectedIndex = -1; describe(); draw();
    }
  });
  canvas.addEventListener('pointercancel', () => { drag = null; });
  return { setOpen, get isOpen() { return open; } };
}
