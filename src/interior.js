import * as THREE from 'three';
import { GALLERY_PIECES, VEHICLE_EXHIBITS } from './collection-catalog.js';
import { buildCityTrafficVehicle } from './engine/city-vehicles.js';

export function createInterior(canvas, getGtPreview, onClose, onInspect = () => {}) {
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x283640);
  const camera = new THREE.PerspectiveCamera(65, 1, 0.1, 90);
  scene.add(new THREE.HemisphereLight(0xffe7c7, 0x71859a, 1.65));
  for (const x of [-4, 4]) {
    const light = new THREE.PointLight(0xffe4bd, 65, 18);
    light.position.set(x, 4.3, 0); scene.add(light);
  }
  function box(w, h, d, x, y, z, color, group, emissive = 0) {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d),
      new THREE.MeshStandardMaterial({ color, emissive, roughness: 0.8 }));
    mesh.position.set(x, y, z); group.add(mesh); return mesh;
  }
  const room = new THREE.Group(); scene.add(room);
  box(20, 0.2, 16, 0, -0.1, 0, 0x899299, room);
  box(20, 0.2, 16, 0, 5, 0, 0xb4b9b8, room);
  for (const x of [-10, 10]) box(0.25, 5, 16, x, 2.5, 0, 0x87949a, room);
  for (const z of [-8, 8]) box(20, 5, 0.25, 0, 2.5, z, 0x9eaaa8, room);
  for (let x = -8; x <= 8; x += 4) for (const z of [-4, 4])
    box(2.5, 0.06, 0.55, x, 4.84, z, 0xffe8b2, room, 0xffcd7c);
  const showroom = new THREE.Group(), shop = new THREE.Group(), gallery = new THREE.Group(), city = new THREE.Group();
  room.add(showroom, shop, gallery, city);
  function plaque(text, x, y, z, group) {
    const canvas = document.createElement('canvas'); canvas.width = 512; canvas.height = 128;
    const ctx = canvas.getContext('2d'); ctx.fillStyle = '#172832'; ctx.fillRect(0, 0, 512, 128);
    ctx.fillStyle = '#f4e5c9'; ctx.font = 'bold 40px sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText(text, 256, 64, 480);
    const texture = new THREE.CanvasTexture(canvas); texture.colorSpace = THREE.SRGBColorSpace;
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(2.8, 0.7),
      new THREE.MeshBasicMaterial({ map: texture }));
    mesh.position.set(x, y, z); group.add(mesh);
  }
  function sculpture(geometry, color, x, y, z, group) {
    const mesh = new THREE.Mesh(geometry, new THREE.MeshStandardMaterial({ color, roughness: 0.34, metalness: 0.25 }));
    mesh.position.set(x, y, z); group.add(mesh); return mesh;
  }
  const sculptures = new Map();
  let gallerySelection = null, interiorType = 'showroom';
  for (const [i, piece] of GALLERY_PIECES.entries()) {
    const x = (i - 1) * 5;
    box(2.7, 0.85, 2.7, x, 0.425, -2, 0x43555f, gallery);
    const geometry = piece.shape === 'prism' ? new THREE.BoxGeometry(1.1, 1.1, 1.1)
      : piece.shape === 'orbit' ? new THREE.TorusGeometry(0.7, 0.22, 12, 32)
      : new THREE.OctahedronGeometry(0.95);
    const artwork = sculpture(geometry, piece.color, x, 1.8, -2, gallery);
    artwork.rotation.y = 0.45; sculptures.set(piece.shape, artwork);
    plaque(piece.name, x, 0.58, -0.63, gallery);
  }
  for (const [i, name] of ['Minar', 'Garden', 'Dome'].entries()) {
    const x = (i - 1) * 5;
    box(2.9, 0.85, 2.9, x, 0.425, -2, 0x43555f, city);
    if (i === 0) {
      sculpture(new THREE.CylinderGeometry(0.24, 0.65, 2.7, 12), 0xd5b58b, x, 2.2, -2, city);
    } else if (i === 1) {
      box(2, 0.3, 2, x, 1, -2, 0x598653, city);
      for (const dx of [-0.6, 0.6]) sculpture(new THREE.SphereGeometry(0.38, 10, 8), 0x43845c, x + dx, 1.5, -2, city);
    } else {
      box(1.8, 1.1, 1.8, x, 1.4, -2, 0xd5b58b, city);
      sculpture(new THREE.SphereGeometry(0.9, 16, 10, 0, Math.PI * 2, 0, Math.PI / 2), 0xd9b472, x, 1.95, -2, city);
    }
    plaque(name, x, 0.58, -0.53, city);
  }
  box(6.5, 0.16, 8, 0, 0.08, -1, 0x394b55, showroom);
  let display = null;
  const exhibitModels = new Map();
  for (const x of [-6, 6]) {
    box(2, 1.1, 1.3, x, 0.55, -4, 0x385965, showroom);
    box(2.2, 0.12, 1.5, x, 1.16, -4, 0xb9a888, showroom);
    box(2, 0.12, 12, x, 0.1, 0, 0x536b74, shop);
    for (const z of [-5, -1, 3]) {
      box(1.4, 2.7, 2.5, x, 1.4, z, 0x52676c, shop);
      for (let y = 0.6; y < 2.7; y += 0.65)
        box(1.55, 0.35, 2.25, x, y, z, [0xb89465, 0x779c83, 0xb77555][Math.floor(y * 3) % 3], shop);
    }
  }
  const overlay = document.createElement('div'); overlay.className = 'interior-ui hidden';
  overlay.innerHTML = '<div><strong></strong><span>WASD move · Drag to look · Esc to exit</span></div><select aria-label="Showroom vehicle"></select><button type="button">Exit interior</button>';
  document.body.append(overlay);
  const touchControls = document.createElement('div');
  touchControls.className = 'interior-touch hidden';
  touchControls.setAttribute('aria-label', 'Interior movement');
  const touchKeys = new Set();
  for (const [code, label] of [['KeyW', '↑'], ['KeyA', '←'], ['KeyS', '↓'], ['KeyD', '→']]) {
    const button = document.createElement('button'); button.type = 'button'; button.textContent = label;
    button.setAttribute('aria-label', 'Move ' + ({ KeyW: 'forward', KeyA: 'left', KeyS: 'back', KeyD: 'right' })[code]);
    button.className = code;
    button.addEventListener('pointerdown', e => { e.preventDefault(); touchKeys.add(code); button.setPointerCapture(e.pointerId); });
    for (const event of ['pointerup', 'pointercancel', 'lostpointercapture'])
      button.addEventListener(event, () => touchKeys.delete(code));
    touchControls.append(button);
  }
  document.body.append(touchControls);
  const exhibitSelect = overlay.querySelector('select');
  function inspectPiece(id) {
    const piece = GALLERY_PIECES.find(p => p.shape === id) || GALLERY_PIECES[0];
    gallerySelection = piece.shape; exhibitSelect.value = piece.shape; onInspect(piece.shape);
  }
  function showExhibit(id) {
    const exhibit = VEHICLE_EXHIBITS.find(e => e.id === id) || VEHICLE_EXHIBITS[0];
    if (display) showroom.remove(display);
    if (exhibit.id === 'gt') display = getGtPreview();
    else {
      if (!exhibitModels.has(exhibit.id)) {
        const model = buildCityTrafficVehicle(parseInt(exhibit.color.slice(1), 16), exhibit.spec);
        exhibitModels.set(exhibit.id, model.group);
      }
      display = exhibitModels.get(exhibit.id).clone(true);
    }
    display.position.set(0, 0.18, -1); display.rotation.set(0, Math.PI / 4, 0); showroom.add(display);
    exhibitSelect.value = exhibit.id;
  }
  exhibitSelect.addEventListener('change', () => {
    if (interiorType === 'gallery') inspectPiece(exhibitSelect.value);
    else showExhibit(exhibitSelect.value);
  });
  let open = false, yaw = 0, pitch = 0, dragging = false, lastX = 0, lastY = 0;
  const pos = new THREE.Vector3();
  function close() {
    if (!open) return;
    open = false; dragging = false; touchKeys.clear(); touchControls.classList.add('hidden'); overlay.classList.add('hidden');
    document.body.classList.remove('interior-active'); onClose();
  }
  overlay.querySelector('button').addEventListener('click', close);
  canvas.addEventListener('pointerdown', e => {
    if (open) { dragging = true; lastX = e.clientX; lastY = e.clientY; canvas.setPointerCapture(e.pointerId); }
  });
  canvas.addEventListener('pointermove', e => {
    if (!open || !dragging) return;
    yaw -= (e.clientX - lastX) * 0.005; pitch = THREE.MathUtils.clamp(pitch - (e.clientY - lastY) * 0.005, -1.2, 1.2);
    lastX = e.clientX; lastY = e.clientY;
  });
  canvas.addEventListener('pointerup', () => { dragging = false; });
  canvas.addEventListener('pointercancel', () => { dragging = false; });
  return {
    get isOpen() { return open; },
    open(type = 'showroom', exhibitId = 'gt') {
      open = true; yaw = 0; pitch = 0; pos.set(0, 1.65, 6);
      interiorType = type;
      showroom.visible = type === 'showroom'; shop.visible = !showroom.visible;
      shop.visible = type === 'shop'; gallery.visible = type === 'gallery'; city.visible = type === 'city';
      exhibitSelect.hidden = type !== 'showroom' && type !== 'gallery';
      exhibitSelect.replaceChildren();
      exhibitSelect.setAttribute('aria-label', type === 'gallery' ? 'Gallery artwork' : 'Showroom vehicle');
      if (type === 'showroom') for (const exhibit of VEHICLE_EXHIBITS) exhibitSelect.add(new Option(exhibit.name, exhibit.id));
      if (type === 'gallery') {
        for (const piece of GALLERY_PIECES) exhibitSelect.add(new Option(piece.name, piece.shape));
        inspectPiece(exhibitId);
      }
      if (type === 'showroom') showExhibit(exhibitId);
      overlay.querySelector('strong').textContent = ({ showroom: 'Car showroom', shop: 'Lahore shop',
        gallery: 'Arcade gallery', city: 'Lahore city gallery' })[type] || 'Gallery';
      overlay.classList.remove('hidden'); document.body.classList.add('interior-active');
      touchControls.classList.remove('hidden');
    },
    close,
    render(renderer, dt, keys) {
      if (interiorType === 'gallery' && sculptures.has(gallerySelection)) sculptures.get(gallerySelection).rotation.y += dt * 0.7;
      const down = code => keys.has(code) || touchKeys.has(code);
      const forward = Number(down('KeyW') || down('ArrowUp')) - Number(down('KeyS') || down('ArrowDown'));
      const side = Number(down('KeyD') || down('ArrowRight')) - Number(down('KeyA') || down('ArrowLeft'));
      const nx = pos.x + (-Math.sin(yaw) * forward + Math.cos(yaw) * side) * dt * 3;
      const nz = pos.z + (-Math.cos(yaw) * forward - Math.sin(yaw) * side) * dt * 3;
      const blocked = (x, z) => (gallery.visible || city.visible)
        ? Math.abs(z + 2) < 1.6 && [-5, 0, 5].some(cx => Math.abs(x - cx) < 1.6)
        : showroom.visible
        ? (Math.abs(x) < 3.5 && z > -5.2 && z < 3.2) || (Math.abs(x) > 4.7 && Math.abs(x) < 7.3 && z < -3)
        : Math.abs(x) > 4.9 && Math.abs(x) < 7.1 && z > -6.5 && z < 4.5;
      if (!blocked(nx, pos.z)) pos.x = nx;
      if (!blocked(pos.x, nz)) pos.z = nz;
      pos.x = THREE.MathUtils.clamp(pos.x, -9, 9); pos.z = THREE.MathUtils.clamp(pos.z, -7, 7);
      camera.position.copy(pos); camera.rotation.order = 'YXZ'; camera.rotation.set(pitch, yaw, 0);
      camera.aspect = canvas.clientWidth / Math.max(1, canvas.clientHeight); camera.updateProjectionMatrix();
      renderer.render(scene, camera);
    },
  };
}
