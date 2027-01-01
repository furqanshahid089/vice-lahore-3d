import { GALLERY_PIECES } from './collection-catalog.js';

export function readGalleryProgress(storage) {
  try {
    const ids = JSON.parse(storage.getItem('vice-lahore-gallery') || '[]');
    return Array.isArray(ids) ? ids.filter(id => GALLERY_PIECES.some(p => p.shape === id)) : [];
  } catch { return []; }
}
export function visitGalleryPiece(storage, id) {
  const visited = new Set(readGalleryProgress(storage));
  if (GALLERY_PIECES.some(p => p.shape === id)) visited.add(id);
  try { storage.setItem('vice-lahore-gallery', JSON.stringify([...visited])); } catch { /* storage unavailable */ }
  return [...visited];
}
