// Garment tile SVG icons (original, minimal line drawings)
const ICONS = {
  tshirt: `<svg viewBox="0 0 40 40" fill="none" stroke="currentColor" stroke-width="1.6"><path d="M10 10 L6 14 L10 18 L12 15 L12 32 L28 32 L28 15 L30 18 L34 14 L30 10 L24 10 Q20 14 16 10 Z"/></svg>`,
  hoodie: `<svg viewBox="0 0 40 40" fill="none" stroke="currentColor" stroke-width="1.6"><path d="M12 10 L7 14 L10 18 L12 16 L12 32 L28 32 L28 16 L30 18 L33 14 L28 10 Q24 7 16 7 Q12 7 12 10 Z M16 7 Q20 16 24 7"/></svg>`,
  longsleeve: `<svg viewBox="0 0 40 40" fill="none" stroke="currentColor" stroke-width="1.6"><path d="M12 10 L4 22 L8 26 L12 22 L12 32 L28 32 L28 22 L32 26 L36 22 L28 10 L24 10 Q20 14 16 10 Z"/></svg>`,
  polo: `<svg viewBox="0 0 40 40" fill="none" stroke="currentColor" stroke-width="1.6"><path d="M10 10 L6 14 L10 18 L12 15 L12 32 L28 32 L28 15 L30 18 L34 14 L30 10 L24 10 L20 14 L16 10 Z M18 10 L20 18 L22 10"/></svg>`,
  jersey: `<svg viewBox="0 0 40 40" fill="none" stroke="currentColor" stroke-width="1.6"><path d="M10 10 L6 14 L10 18 L12 15 L12 32 L28 32 L28 15 L30 18 L34 14 L30 10 L24 10 Q20 15 16 10 Z M18 20 L22 20 M18 24 L22 24"/></svg>`,
  tanktop: `<svg viewBox="0 0 40 40" fill="none" stroke="currentColor" stroke-width="1.6"><path d="M14 8 L14 10 L14 32 L26 32 L26 10 L26 8 Q23 6 20 6 Q17 6 14 8 Z M14 10 Q12 9 12 12 M26 10 Q28 9 28 12"/></svg>`,
  crewneck: `<svg viewBox="0 0 40 40" fill="none" stroke="currentColor" stroke-width="1.6"><path d="M12 10 L4 22 L8 26 L12 22 L12 32 L28 32 L28 22 L32 26 L36 22 L28 10 L24 10 Q20 13 16 10 Z"/><circle cx="20" cy="11" r="3"/></svg>`,
  vneck: `<svg viewBox="0 0 40 40" fill="none" stroke="currentColor" stroke-width="1.6"><path d="M10 10 L6 14 L10 18 L12 15 L12 32 L28 32 L28 15 L30 18 L34 14 L30 10 L24 10 L20 18 L16 10 Z"/></svg>`,
};

export function buildGarmentGrid(container, kinds, current, onPick) {
  container.innerHTML = '';
  for (const k of kinds) {
    const tile = document.createElement('button');
    tile.className = 'garment-tile' + (k.id === current ? ' active' : '');
    tile.innerHTML = `${ICONS[k.id] || ICONS.tshirt}<span>${k.name}</span>`;
    tile.onclick = () => onPick(k.id);
    container.appendChild(tile);
  }
}

export function toast(msg, ms = 1800) {
  const el = document.getElementById('toast');
  if (!el) return;
  el.textContent = msg;
  el.classList.add('show');
  clearTimeout(toast._t);
  toast._t = setTimeout(() => el.classList.remove('show'), ms);
}

export function openModal({ title, body, extra = '' }) {
  document.getElementById('modal-title').textContent = title;
  document.getElementById('modal-body').textContent = body;
  document.getElementById('modal-extra').innerHTML = extra;
  document.getElementById('modal').classList.add('open');
}
export function closeModal() { document.getElementById('modal').classList.remove('open'); }

export function renderLayersList(container, face, layers, selectedId, handlers) {
  container.innerHTML = '';
  if (!layers.length) {
    container.innerHTML = `<p style="color:var(--text-muted);font-size:12px;margin:0">No layers on this face yet. Upload artwork or add text.</p>`;
    return;
  }
  for (const l of layers) {
    const row = document.createElement('div');
    row.className = 'layer' + (l.id === selectedId ? ' active' : '');
    const thumbBg = l.type === 'image' && l.image
      ? `background-image:url(${l.image.src})`
      : `background:var(--surface-3)`;
    const name = l.type === 'image'
      ? (l.name || 'Image')
      : (`"${(l.text || '').slice(0, 20)}"`);
    row.innerHTML = `
      <div class="thumb" style="${thumbBg}"></div>
      <div class="meta">
        <div class="name">${escapeHtml(name)}</div>
        <div class="face">${l.type}</div>
      </div>
      <button class="del" data-id="${l.id}" title="Delete">✕</button>
    `;
    row.onclick = (e) => {
      if (e.target.classList.contains('del')) {
        handlers.onDelete(l.id);
      } else {
        handlers.onSelect(l.id);
      }
    };
    container.appendChild(row);
  }
}

function escapeHtml(s) {
  return String(s).replace(/[&<>"']/g, c => ({ '&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;' }[c]));
}

export function bindRange(id, valId, onInput, formatter = v => v) {
  const el = document.getElementById(id);
  const val = valId ? document.getElementById(valId) : null;
  el.addEventListener('input', () => {
    if (val) val.textContent = formatter(el.value);
    onInput(parseFloat(el.value));
  });
  return (v) => { el.value = v; if (val) val.textContent = formatter(v); };
}

export function bindPillRow(containerId, onChange) {
  const el = document.getElementById(containerId);
  el.addEventListener('click', e => {
    const b = e.target.closest('button');
    if (!b) return;
    el.querySelectorAll('button').forEach(x => x.classList.remove('on'));
    b.classList.add('on');
    onChange(b.dataset.face || b.dataset.light || b.dataset.mode || b.dataset.value);
  });
}
