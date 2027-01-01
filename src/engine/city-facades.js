import * as THREE from 'three';

// Shared facade textures keep window lighting cheap across streamed buildings.
export function createCityFacades() {
  const styles = ['residential', 'commercial', 'heritage'];
  const materials = {};
  for (const [index, style] of styles.entries()) {
    const canvas = document.createElement('canvas'), glow = document.createElement('canvas'), rough = document.createElement('canvas');
    canvas.width = glow.width = rough.width = 256; canvas.height = glow.height = rough.height = 256;
    const ctx = canvas.getContext('2d'), light = glow.getContext('2d'), roughCtx = rough.getContext('2d');
    roughCtx.fillStyle = '#eeeeee'; roughCtx.fillRect(0, 0, 256, 256);
    ctx.fillStyle = ['#ded1bc', '#d3d5cd', '#c69572'][index]; ctx.fillRect(0, 0, 256, 256);
    light.fillStyle = '#000'; light.fillRect(0, 0, 256, 256);
    let seed = 531 + index * 167;
    const random = () => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return seed / 4294967296; };
    // Fine plaster variation breaks up the repeated window grid.
    for (let n = 0; n < 5200; n++) {
      ctx.fillStyle = random() < 0.5 ? 'rgba(51,42,33,.12)' : 'rgba(255,244,225,.19)';
      ctx.fillRect(random() * 256, random() * 256, 1 + random() * 2, 1);
    }
    const cols = index === 1 ? 5 : 4, rows = 4, cw = 256 / cols, ch = 256 / rows;
    for (let row = 0; row < rows; row++) {
      const y = row * ch;
      ctx.fillStyle = 'rgba(45,38,32,.18)'; ctx.fillRect(0, y, 256, 3);
      ctx.fillStyle = 'rgba(255,244,218,.45)'; ctx.fillRect(0, y + ch - 4, 256, 3);
      for (let col = 0; col < cols; col++) {
        const x = col * cw + cw * 0.19, w = cw * 0.62, top = y + 10, h = 40;
        roughCtx.fillStyle = '#353535'; roughCtx.fillRect(x, top, w, h);
        ctx.fillStyle = '#575953'; ctx.fillRect(x - 2, top - 2, w + 4, h + 4);
        const glass = ctx.createLinearGradient(0, top, 0, top + h);
        glass.addColorStop(0, '#71919e'); glass.addColorStop(1, '#304650');
        ctx.fillStyle = glass;
        if (index === 2) {
          ctx.beginPath(); ctx.moveTo(x, top + h); ctx.lineTo(x, top + w / 2);
          ctx.quadraticCurveTo(x, top, x + w / 2, top);
          ctx.quadraticCurveTo(x + w, top, x + w, top + w / 2);
          ctx.lineTo(x + w, top + h); ctx.closePath(); ctx.fill();
        } else ctx.fillRect(x, top, w, h);
        if (random() < (index === 1 ? 0.72 : 0.49)) {
          light.fillStyle = random() < 0.8 ? '#ffc776' : '#9bd9ed';
          light.fillRect(x + 2, top + 2, w - 4, h - 4);
          light.fillStyle = '#29231c'; light.fillRect(x + w / 2 - 1, top, 2, h);
        }
        ctx.fillStyle = '#68716d'; ctx.fillRect(x + w / 2 - 1, top, 2, h);
        if (index !== 1) {
          ctx.fillStyle = '#a49a86'; ctx.fillRect(x - 4, top + h, w + 8, 4);
          ctx.fillStyle = '#756e61'; ctx.fillRect(x - 3, top + h - 6, w + 6, 2);
        }
        if (index === 1) {
          ctx.fillStyle = 'rgba(235,240,230,.45)'; ctx.fillRect(x + 2, top + 3, 2, h - 6);
        }
      }
    }
    const map = new THREE.CanvasTexture(canvas), emissiveMap = new THREE.CanvasTexture(glow), roughnessMap = new THREE.CanvasTexture(rough);
    map.wrapS = map.wrapT = emissiveMap.wrapS = emissiveMap.wrapT = roughnessMap.wrapS = roughnessMap.wrapT = THREE.RepeatWrapping;
    map.colorSpace = emissiveMap.colorSpace = THREE.SRGBColorSpace;
    map.anisotropy = emissiveMap.anisotropy = 4;
    materials[style] = new THREE.MeshStandardMaterial({
      map, emissiveMap, roughnessMap, emissive: 0xffffff, emissiveIntensity: 0, roughness: 0.9, metalness: 0.12,
    });
  }
  return {
    materials,
    updateNight(night) { for (const m of Object.values(materials)) m.emissiveIntensity = night * 0.95; },
  };
}
