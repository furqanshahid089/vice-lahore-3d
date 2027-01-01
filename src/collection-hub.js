import { CAR_EDITIONS, VEHICLE_EXHIBITS, GALLERY_PIECES, PROJECT_ISSUES, findEdition } from './collection-catalog.js';

export function createCollectionHub({ getGarage, getModel, selectModel, getGalleryProgress, applyEdition, visit, onClose }) {
  const panel = document.createElement('section');
  panel.className = 'collection-panel hidden';
  panel.setAttribute('role', 'dialog');
  panel.setAttribute('aria-modal', 'true');
  panel.setAttribute('aria-label', 'Collections and showrooms');
  panel.innerHTML = `<div class="collection-card">
    <header><div><small>VICE LAHORE</small><h2>Collections &amp; showrooms</h2></div>
      <button type="button" data-close aria-label="Close collections">×</button></header>
    <nav aria-label="Collection sections"></nav>
    <div class="collection-content"></div>
  </div>`;
  document.body.append(panel);
  const nav = panel.querySelector('nav'), content = panel.querySelector('.collection-content');
  const sections = [['cars', 'Car collection'], ['gallery', 'Gun collection'], ['city', 'City gallery'], ['issues', 'Project issues']];
  let open = false, selected = 'cars', previousFocus = null;
  function element(tag, text, className) {
    const el = document.createElement(tag);
    if (text) el.textContent = text;
    if (className) el.className = className;
    return el;
  }
  function action(text, handler) {
    const button = element('button', text);
    button.type = 'button'; button.addEventListener('click', handler); return button;
  }
  function render() {
    nav.replaceChildren(); content.replaceChildren();
    for (const [id, name] of sections) {
      const button = action(name, () => { selected = id; render(); });
      button.setAttribute('aria-current', String(selected === id)); nav.append(button);
    }
    if (selected === 'cars') {
      content.append(element('p', 'Choose a visual edition for the Vice GT or select another playable vehicle below.'));
      const grid = element('div', '', 'collection-grid');
      const current = findEdition(getGarage());
      for (const edition of CAR_EDITIONS) {
        const card = element('article', '', 'collection-item');
        const swatch = element('div', '', 'collection-swatch'); swatch.style.background = edition.color;
        card.append(swatch, element('h3', edition.name), element('p', edition.rims + ' rims · ' + (edition.spoiler ? 'Spoiler' : 'No spoiler')));
        const button = action(current?.id === edition.id ? 'Selected' : 'Select edition', () => { applyEdition(edition); render(); });
        button.disabled = current?.id === edition.id; card.append(button); grid.append(card);
      }
      content.append(grid, action('Visit car showroom', () => visit('showroom')));
      content.append(element('h3', 'Vehicle collection'), element('p', 'Select a vehicle to drive it, or preview it in the showroom.'));
      const exhibits = element('div', '', 'collection-grid');
      for (const exhibit of VEHICLE_EXHIBITS) {
        const card = element('article', '', 'collection-item');
        const swatch = element('div', '', 'collection-swatch'); swatch.style.background = exhibit.color;
        const choose = action(getModel() === exhibit.id ? 'Selected' : 'Use vehicle', () => { selectModel(exhibit.id); render(); });
        choose.disabled = getModel() === exhibit.id;
        card.append(swatch, element('h3', exhibit.name), choose, action('Preview model', () => visit('showroom', exhibit.id)));
        exhibits.append(card);
      }
      content.append(exhibits);
    } else if (selected === 'gallery') {
      const visited = getGalleryProgress();
      content.append(element('p', 'Explore the abstract arcade exhibits · ' + new Set(visited).size + '/' + GALLERY_PIECES.length + ' inspected.'));
      const grid = element('div', '', 'collection-grid');
      for (const piece of GALLERY_PIECES) {
        const card = element('article', '', 'collection-item');
        const swatch = element('div', '', 'collection-swatch'); swatch.style.background = piece.color;
        card.append(swatch, element('h3', piece.name),
          action(visited.includes(piece.shape) ? 'Inspect again' : 'Inspect artwork', () => visit('gallery', piece.shape)));
        grid.append(card);
      }
      content.append(grid, action('Visit gallery', () => visit('gallery', GALLERY_PIECES[0].shape)));
    } else if (selected === 'city') {
      content.append(element('p', 'Explore the architectural exhibits in the Lahore city gallery.'));
      content.append(action('Visit city gallery', () => visit('city')));
    } else {
      content.append(element('p', 'Known limitations from the current project structure.'));
      for (const issue of PROJECT_ISSUES) {
        const card = element('article', '', 'collection-issue');
        card.append(element('small', issue.area), element('h3', issue.title), element('p', issue.detail));
        content.append(card);
      }
    }
  }
  function close(restore = true) {
    if (!open) return;
    open = false; panel.classList.add('hidden'); onClose();
    if (restore) previousFocus?.focus();
  }
  panel.querySelector('[data-close]').addEventListener('click', () => close());
  render();
  return {
    get isOpen() { return open; },
    open(section = 'cars') {
      previousFocus = document.activeElement; selected = sections.some(([id]) => id === section) ? section : 'cars';
      open = true; render(); panel.classList.remove('hidden'); panel.querySelector('[data-close]').focus();
    },
    close,
  };
}
