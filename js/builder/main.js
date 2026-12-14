import { createScene } from './scene.js';
import { buildGarment, GARMENT_KINDS, SIZES, getScaledPrintAreas } from './garments.js';
import { createArtworkStore, loadImage, vectorizeImage, removeBackground } from './artwork.js';
import {
  exportRenderPNG, exportPrintFilePNG, exportSpecSheetSVG,
  downloadDataUrl, downloadText, recordTurntable,
} from './export.js';
import {
  buildGarmentGrid, toast, openModal, closeModal,
  renderLayersList, bindRange, bindPillRow,
} from './ui.js';
import { createShirtTemplate, renderMockup } from './mockup.js';
import {
  saveProject, loadProject, listProjects, deleteProject,
  serializeDesign, deserializeLayers,
} from './projects.js';

const sceneCanvas = document.getElementById('scene');
const mockupCanvas = document.getElementById('mockup');
const sceneApi = createScene(sceneCanvas);

let garment = null;
let art = null;
let activeFace = 'front';
let currentKind = 'tshirt';
let currentSize = 'M';
let bodyColor = '#4a7c59';
let viewMode = 'mockup';
let currentProjectId = null;
let shirtTemplate = createShirtTemplate({ width: 1200, height: 1400 });

// ------- Undo / Redo -------
const undoStack = [];
const redoStack = [];
const MAX_UNDO = 40;

function pushUndo() {
  if (!art) return;
  const snap = {};
  for (const f of ['front','back','left','right']) {
    snap[f] = art.state[f].map(l => ({ ...l }));
  }
  undoStack.push({ kind: currentKind, color: bodyColor, face: activeFace, size: currentSize, layers: snap });
  if (undoStack.length > MAX_UNDO) undoStack.shift();
  redoStack.length = 0;
}

function restoreSnapshot(snap) {
  if (snap.kind !== currentKind) {
    loadGarment(snap.kind);
    buildGarmentGrid(document.getElementById('garment-grid'), GARMENT_KINDS, snap.kind, pickGarment);
  }
  if (snap.color !== bodyColor) {
    bodyColor = snap.color;
    document.getElementById('garment-color').value = bodyColor;
    document.getElementById('garment-color-val').textContent = bodyColor;
    garment.setBodyColor(bodyColor);
  }
  if (snap.size !== currentSize) {
    currentSize = snap.size;
    document.getElementById('size-select').value = currentSize;
    garment.printAreas = getScaledPrintAreas(currentKind, currentSize);
  }
  // Clear and restore layers
  for (const f of ['front','back','left','right']) {
    art.state[f] = [];
  }
  for (const f of ['front','back','left','right']) {
    for (const l of (snap.layers[f] || [])) {
      art.state[f].push({ ...l });
    }
  }
  art.repaintAll();
  activeFace = snap.face;
  art.state.activeFace = activeFace;
  refreshLayers();
  refreshSelectedPanel();
  refreshDims();
  refreshFaceChip();
  scheduleMockup();
}

function undo() {
  if (!undoStack.length) { toast('Nothing to undo'); return; }
  const snap = {};
  for (const f of ['front','back','left','right']) {
    snap[f] = art.state[f].map(l => ({ ...l }));
  }
  redoStack.push({ kind: currentKind, color: bodyColor, face: activeFace, size: currentSize, layers: snap });
  restoreSnapshot(undoStack.pop());
  toast('Undo');
}

function redo() {
  if (!redoStack.length) { toast('Nothing to redo'); return; }
  const snap = {};
  for (const f of ['front','back','left','right']) {
    snap[f] = art.state[f].map(l => ({ ...l }));
  }
  undoStack.push({ kind: currentKind, color: bodyColor, face: activeFace, size: currentSize, layers: snap });
  restoreSnapshot(redoStack.pop());
  toast('Redo');
}

document.getElementById('btn-undo').addEventListener('click', undo);
document.getElementById('btn-redo').addEventListener('click', redo);
document.addEventListener('keydown', (e) => {
  if (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA' || e.target.tagName === 'SELECT') return;
  if ((e.ctrlKey || e.metaKey) && e.key === 'z' && !e.shiftKey) { e.preventDefault(); undo(); }
  if ((e.ctrlKey || e.metaKey) && (e.key === 'y' || (e.key === 'z' && e.shiftKey))) { e.preventDefault(); redo(); }
  if (e.key === 'Delete' || e.key === 'Backspace') {
    const sel = art && art.selected();
    if (sel) { pushUndo(); art.removeLayer(activeFace, sel.layer.id); refreshLayers(); refreshSelectedPanel(); }
  }
});

// ------- Mockup -------

function sizeMockupCanvasToStage() {
  const stage = document.getElementById('stage');
  const rect = stage.getBoundingClientRect();
  const dpr = Math.min(window.devicePixelRatio, 2);
  mockupCanvas.width  = Math.max(1, Math.round(rect.width  * dpr));
  mockupCanvas.height = Math.max(1, Math.round(rect.height * dpr));
  mockupCanvas.style.width  = rect.width + 'px';
  mockupCanvas.style.height = rect.height + 'px';
}

function drawMockup() {
  if (viewMode !== 'mockup' || !garment) return;
  sizeMockupCanvasToStage();
  renderMockup({
    outCanvas: mockupCanvas,
    template: shirtTemplate,
    color: bodyColor,
    faceCanvases: {
      front: garment.faces.front.canvas,
      back:  garment.faces.back.canvas,
      left:  garment.faces.left.canvas,
      right: garment.faces.right.canvas,
    },
    view: activeFace === 'back' ? 'back' : 'front',
    background: '#0a1628',
    showPrintZone: false,
  });
}

let _mockupPending = false;
function scheduleMockup() {
  if (viewMode !== 'mockup') return;
  if (_mockupPending) return;
  _mockupPending = true;
  requestAnimationFrame(() => {
    _mockupPending = false;
    drawMockup();
  });
}

new ResizeObserver(() => scheduleMockup()).observe(document.getElementById('stage'));

function setViewMode(mode) {
  viewMode = mode;
  if (mode === 'mockup') {
    sceneCanvas.style.display = 'none';
    mockupCanvas.style.display = '';
    scheduleMockup();
  } else {
    mockupCanvas.style.display = 'none';
    sceneCanvas.style.display = '';
    requestAnimationFrame(() => sceneApi.resize && sceneApi.resize());
  }
}

function loadGarment(kind) {
  if (garment) sceneApi.garmentGroup.remove(garment.group);
  garment = buildGarment(kind);
  garment.setBodyColor(bodyColor);
  garment.printAreas = getScaledPrintAreas(kind, currentSize);
  sceneApi.garmentGroup.add(garment.group);
  art = createArtworkStore(garment);
  const origDirty = garment.markFaceDirty;
  garment.markFaceDirty = (face) => { origDirty(face); scheduleMockup(); };
  currentKind = kind;
  document.getElementById('chip-garment').textContent = garment.name;
  refreshLayers();
  refreshFaceChip();
  refreshDims();
  scheduleMockup();
}

function setFace(face) {
  activeFace = face;
  art.state.activeFace = face;
  document.getElementById('chip-face').textContent = labelFor(face);
  refreshFaceChip();
  refreshLayers();
  refreshDims();
  const layers = art.listFace(face);
  if (layers.length) {
    art.select(layers[layers.length - 1].id);
  } else {
    art.select(null);
  }
  refreshSelectedPanel();
  scheduleMockup();
}

function labelFor(face) {
  return { front: 'Front', back: 'Back', left: 'Left sleeve', right: 'Right sleeve' }[face];
}

function refreshFaceChip() {
  document.getElementById('chip-face').textContent = labelFor(activeFace);
}

function refreshLayers() {
  const list = document.getElementById('layers');
  renderLayersList(list, activeFace, art.listFace(activeFace), art.state.selectedId, {
    onSelect: (id) => { art.select(id); refreshSelectedPanel(); refreshLayers(); },
    onDelete: (id) => { pushUndo(); art.removeLayer(activeFace, id); refreshSelectedPanel(); refreshLayers(); },
  });
}

function refreshDims() {
  const a = garment.printAreas[activeFace];
  const unit = document.getElementById('unit').value;
  const conv = (mm) => unit === 'cm' ? (mm/10).toFixed(1) : unit === 'in' ? (mm/25.4).toFixed(2) : String(mm);
  document.getElementById('chip-dims').textContent = `${conv(a.width_mm)} × ${conv(a.height_mm)} ${unit}`;
  document.getElementById('face-w').value = a.width_mm;
  document.getElementById('face-h').value = a.height_mm;
  document.getElementById('face-w-unit').textContent = 'mm';
  document.getElementById('face-h-unit').textContent = 'mm';
}

function refreshSelectedPanel() {
  const panel = document.getElementById('layer-controls');
  const sel = art.selected();
  if (!sel) { panel.style.display = 'none'; return; }
  panel.style.display = '';
  const l = sel.layer;
  document.getElementById('art-x').value = l.x || 0;
  document.getElementById('art-y').value = l.y || 0;
  document.getElementById('art-scale').value = l.scale || 40;
  document.getElementById('art-rot').value = l.rotation || 0;
  document.getElementById('art-tint').value = l.tint || '#ffffff';
  document.getElementById('art-tint-on').checked = !!l.tintOn;
  document.getElementById('art-halftone').value = l.halftone || 0;
  document.getElementById('art-x-val').textContent = l.x || 0;
  document.getElementById('art-y-val').textContent = l.y || 0;
  document.getElementById('art-scale-val').textContent = (l.scale || 40) + '%';
  document.getElementById('art-rot-val').textContent = (l.rotation || 0) + '°';
  document.getElementById('art-halftone-val').textContent = (l.halftone || 0) > 0 ? (l.halftone + ' px') : 'off';
}

// ------- Build garment grid -------
function snapshotLayers() {
  if (!art) return null;
  const snap = {};
  for (const f of ['front','back','left','right']) {
    snap[f] = art.state[f].map(l => ({ ...l }));
  }
  return snap;
}

function pickGarment(id) {
  pushUndo();
  const snap = snapshotLayers();
  loadGarment(id);
  if (snap) {
    for (const f of ['front','back','left','right']) {
      for (const l of snap[f]) {
        const { id: _, ...rest } = l;
        art.addLayer(f, rest);
      }
    }
    art.select(null);
    refreshLayers();
    refreshSelectedPanel();
  }
  buildGarmentGrid(document.getElementById('garment-grid'), GARMENT_KINDS, id, pickGarment);
}

// Initial garment
loadGarment('tshirt');
buildGarmentGrid(document.getElementById('garment-grid'), GARMENT_KINDS, 'tshirt', pickGarment);

// ------- Size selector -------
document.getElementById('size-select').addEventListener('change', (e) => {
  pushUndo();
  currentSize = e.target.value;
  garment.printAreas = getScaledPrintAreas(currentKind, currentSize);
  refreshDims();
});

// ------- Face / lighting switches -------
bindPillRow('face-switch', (face) => setFace(face));
bindPillRow('light-switch', (name) => sceneApi.setLighting(name));

// ------- Garment color -------
const gc = document.getElementById('garment-color');
const gcVal = document.getElementById('garment-color-val');
gc.addEventListener('input', () => {
  bodyColor = gc.value;
  gcVal.textContent = bodyColor;
  garment.setBodyColor(bodyColor);
  scheduleMockup();
});
document.getElementById('garment-preset').addEventListener('change', (e) => {
  pushUndo();
  bodyColor = e.target.value;
  gc.value = bodyColor; gcVal.textContent = bodyColor;
  garment.setBodyColor(bodyColor);
  scheduleMockup();
});

// ------- Material -------
bindRange('mat-rough', 'mat-rough-val', v => garment.setMaterial({ roughness: v }), v => (+v).toFixed(2));
bindRange('mat-metal', 'mat-metal-val', v => garment.setMaterial({ metalness: v }), v => (+v).toFixed(2));

// ------- View mode toggle (Mockup / 3D) -------
bindPillRow('view-mode', (mode) => setViewMode(mode));

// ------- Background -------
document.getElementById('bg-color').addEventListener('input', (e) => sceneApi.setBackground(e.target.value));

// ------- Measurements -------
document.getElementById('face-w').addEventListener('input', (e) => {
  garment.printAreas[activeFace].width_mm = Math.max(10, parseFloat(e.target.value) || 0);
  refreshDims();
});
document.getElementById('face-h').addEventListener('input', (e) => {
  garment.printAreas[activeFace].height_mm = Math.max(10, parseFloat(e.target.value) || 0);
  refreshDims();
});
document.getElementById('unit').addEventListener('change', refreshDims);

// ------- File upload -------
const fileInput = document.getElementById('file-input');
const uploader = document.getElementById('uploader');
uploader.addEventListener('click', () => fileInput.click());
fileInput.addEventListener('change', async () => {
  const f = fileInput.files?.[0];
  if (!f) return;
  await handleFile(f);
  fileInput.value = '';
});
['dragover', 'dragenter'].forEach(ev => uploader.addEventListener(ev, (e) => {
  e.preventDefault(); uploader.classList.add('drag');
}));
['dragleave', 'drop'].forEach(ev => uploader.addEventListener(ev, (e) => {
  e.preventDefault(); uploader.classList.remove('drag');
}));
uploader.addEventListener('drop', async (e) => {
  const f = e.dataTransfer.files?.[0];
  if (!f) return;
  await handleFile(f);
});

async function handleFile(f) {
  if (f.size > 10 * 1024 * 1024) { toast('File too large (10 MB max)'); return; }
  try {
    pushUndo();
    const img = await loadImage(f);
    art.addLayer(activeFace, {
      type: 'image',
      image: img,
      name: f.name,
      x: 0, y: 0, scale: 40, rotation: 0, tint: '#ffffff', tintOn: false, halftone: 0,
    });
    refreshLayers();
    refreshSelectedPanel();
    toast('Added ' + f.name);
  } catch (err) {
    console.error(err);
    toast('Could not load that image');
  }
}

// ------- Add text (inline input, no prompt) -------
const textInputBox = document.getElementById('text-input-box');
const textInput = document.getElementById('text-input');

document.getElementById('btn-text').addEventListener('click', () => {
  textInputBox.style.display = textInputBox.style.display === 'none' ? '' : 'none';
  if (textInputBox.style.display !== 'none') {
    textInput.value = 'KINGS';
    textInput.focus();
    textInput.select();
  }
});

document.getElementById('text-cancel').addEventListener('click', () => {
  textInputBox.style.display = 'none';
});

document.getElementById('text-add').addEventListener('click', () => {
  const text = textInput.value.trim();
  if (!text) { toast('Enter some text'); return; }
  pushUndo();
  const font = document.getElementById('text-font').value;
  const color = document.getElementById('text-color').value;
  const bold = document.getElementById('text-bold').checked;
  art.addLayer(activeFace, {
    type: 'text',
    text,
    font,
    fontWeight: bold ? 800 : 400,
    fontColor: color,
    x: 0, y: 0, scale: 40, rotation: 0, tint: '#ffffff', tintOn: false, halftone: 0,
  });
  refreshLayers();
  refreshSelectedPanel();
  textInputBox.style.display = 'none';
  toast('Added text');
});

textInput.addEventListener('keydown', (e) => {
  if (e.key === 'Enter') document.getElementById('text-add').click();
  if (e.key === 'Escape') textInputBox.style.display = 'none';
});

// ------- Vectorize selected layer -------
document.getElementById('btn-vectorize').addEventListener('click', async () => {
  const sel = art.selected();
  if (!sel || sel.layer.type !== 'image') { toast('Select an image layer first'); return; }
  pushUndo();
  const v = await vectorizeImage(sel.layer.image, 128);
  art.updateLayer(sel.layer.id, { image: v });
  refreshLayers();
  toast('Vectorized');
});

// ------- Remove background -------
document.getElementById('btn-remove-bg').addEventListener('click', async () => {
  const sel = art.selected();
  if (!sel || sel.layer.type !== 'image') { toast('Select an image layer first'); return; }
  pushUndo();
  const cleaned = await removeBackground(sel.layer.image, 40);
  art.updateLayer(sel.layer.id, { image: cleaned });
  refreshLayers();
  toast('Background removed');
});

// ------- Selected layer controls -------
bindRange('art-x', 'art-x-val', (v) => { pushUndo(); updateSel({ x: v }); });
bindRange('art-y', 'art-y-val', (v) => { pushUndo(); updateSel({ y: v }); });
bindRange('art-scale', 'art-scale-val', (v) => { pushUndo(); updateSel({ scale: v }); }, v => v + '%');
bindRange('art-rot', 'art-rot-val', (v) => { pushUndo(); updateSel({ rotation: v }); }, v => v + '°');
document.getElementById('art-tint').addEventListener('input', (e) => updateSel({ tint: e.target.value }));
document.getElementById('art-tint-on').addEventListener('change', (e) => { pushUndo(); updateSel({ tintOn: e.target.checked }); });
bindRange('art-halftone', 'art-halftone-val', (v) => { pushUndo(); updateSel({ halftone: v }); }, v => (+v > 0 ? v + ' px' : 'off'));

function updateSel(patch) {
  const sel = art.selected();
  if (!sel) return;
  art.updateLayer(sel.layer.id, patch);
}

document.getElementById('btn-duplicate').addEventListener('click', () => {
  const sel = art.selected();
  if (!sel) return;
  pushUndo();
  art.duplicateLayer(sel.layer.id);
  refreshLayers();
  refreshSelectedPanel();
});
document.getElementById('btn-delete').addEventListener('click', () => {
  const sel = art.selected();
  if (!sel) return;
  pushUndo();
  art.removeLayer(activeFace, sel.layer.id);
  refreshLayers();
  refreshSelectedPanel();
});

// ------- Top bar -------
document.getElementById('btn-reset').addEventListener('click', () => {
  if (!confirm('Clear all artwork on all faces?')) return;
  pushUndo();
  art.reset();
  refreshLayers();
  refreshSelectedPanel();
  toast('Cleared');
});
document.getElementById('btn-center').addEventListener('click', () => sceneApi.resetView());

document.getElementById('btn-render').addEventListener('click', () => {
  const url = exportRenderPNG(sceneApi.renderer, sceneApi.scene, sceneApi.camera);
  downloadDataUrl(url, `kings-design-${currentKind}-${stamp()}.png`);
  toast('Render saved');
});

document.getElementById('btn-print').addEventListener('click', () => {
  const faceCanvas = garment.faces[activeFace].canvas;
  const { dataUrl, width_px, height_px } = exportPrintFilePNG(faceCanvas, garment.printAreas[activeFace]);
  downloadDataUrl(dataUrl, `print-${currentKind}-${activeFace}-${stamp()}.png`);
  openModal({
    title: 'Print file ready',
    body: `Exported ${width_px} × ${height_px} px at 300 DPI — ready for DTF, DTG, screen print, or sublimation.`,
  });
});

document.getElementById('btn-spec').addEventListener('click', () => {
  const svg = exportSpecSheetSVG({
    garmentName: garment.name,
    bodyColor,
    faces: garment.faces,
    printAreas: garment.printAreas,
    unit: document.getElementById('unit').value,
  });
  downloadText(svg, `spec-${currentKind}-${stamp()}.svg`, 'image/svg+xml');
  toast('Spec sheet downloaded');
});

document.getElementById('btn-turntable').addEventListener('click', async (e) => {
  const btn = e.currentTarget;
  btn.disabled = true;
  btn.textContent = 'Recording…';
  sceneApi.setTurntable(false);
  try {
    const url = await recordTurntable(sceneApi.renderer, sceneApi.scene, sceneApi.camera, sceneApi.garmentGroup, {
      duration: 6, fps: 30,
      onProgress: (t) => { btn.textContent = `Recording… ${Math.round(t*100)}%`; },
    });
    const a = document.createElement('a');
    a.href = url; a.download = `turntable-${currentKind}-${stamp()}.webm`;
    document.body.appendChild(a); a.click(); a.remove();
    toast('360° video saved');
  } catch (err) {
    console.error(err);
    toast('Could not record video');
  } finally {
    btn.disabled = false;
    btn.textContent = '360° video';
  }
});

document.getElementById('modal-close').addEventListener('click', closeModal);
document.getElementById('modal').addEventListener('click', (e) => {
  if (e.target.id === 'modal') closeModal();
});

// ------- Project save / load -------
async function doSaveProject() {
  const proj = serializeDesign({
    garmentKind: currentKind,
    bodyColor,
    activeFace,
    size: currentSize,
    artState: art.state,
  });
  if (currentProjectId) proj.id = currentProjectId;
  proj.name = currentKind.charAt(0).toUpperCase() + currentKind.slice(1) + ' — ' + stamp();
  proj.updatedAt = Date.now();
  try {
    await saveProject(proj);
    currentProjectId = proj.id;
    toast('Project saved');
    refreshProjectList();
  } catch (err) {
    console.error(err);
    toast('Could not save');
  }
}

async function doLoadProject(id) {
  try {
    const proj = await loadProject(id);
    if (!proj) { toast('Project not found'); return; }
    currentProjectId = proj.id;
    currentKind = proj.garmentKind || 'tshirt';
    currentSize = proj.size || 'M';
    bodyColor = proj.bodyColor || '#4a7c59';

    document.getElementById('garment-color').value = bodyColor;
    document.getElementById('garment-color-val').textContent = bodyColor;
    document.getElementById('size-select').value = currentSize;

    loadGarment(currentKind);
    buildGarmentGrid(document.getElementById('garment-grid'), GARMENT_KINDS, currentKind, pickGarment);

    const restored = await deserializeLayers(proj.faces);
    for (const f of ['front','back','left','right']) {
      for (const l of (restored[f] || [])) {
        const { id: _, ...rest } = l;
        art.addLayer(f, rest);
      }
    }

    activeFace = proj.activeFace || 'front';
    art.state.activeFace = activeFace;
    refreshLayers();
    refreshSelectedPanel();
    refreshDims();
    refreshFaceChip();
    scheduleMockup();
    toast('Loaded: ' + (proj.name || 'Untitled'));
  } catch (err) {
    console.error(err);
    toast('Could not load project');
  }
}

async function refreshProjectList() {
  const container = document.getElementById('project-list');
  if (!container) return;
  try {
    const projects = await listProjects();
    projects.sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
    if (!projects.length) {
      container.innerHTML = '<p style="color:var(--text-muted);font-size:12px;margin:0">No saved projects yet.</p>';
      return;
    }
    container.innerHTML = '';
    for (const p of projects.slice(0, 10)) {
      const row = document.createElement('div');
      row.className = 'layer' + (p.id === currentProjectId ? ' active' : '');
      const date = new Date(p.updatedAt || p.createdAt).toLocaleDateString();
      row.innerHTML = `
        <div class="meta" style="flex:1;min-width:0">
          <div class="name">${escapeHtml(p.name || 'Untitled')}</div>
          <div class="face">${date} · ${p.garmentKind || 'tshirt'}</div>
        </div>
        <button class="del" data-pid="${p.id}" title="Delete">✕</button>
      `;
      row.addEventListener('click', (e) => {
        if (e.target.dataset.pid) {
          if (confirm('Delete this project?')) {
            deleteProject(e.target.dataset.pid).then(() => {
              if (currentProjectId === e.target.dataset.pid) currentProjectId = null;
              refreshProjectList();
              toast('Deleted');
            });
          }
        } else {
          doLoadProject(p.id);
        }
      });
      container.appendChild(row);
    }
  } catch (err) {
    console.error(err);
  }
}

function escapeHtml(s) {
  return String(s).replace(/[&<>"']/g, c => ({ '&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;' }[c]));
}

document.getElementById('btn-save').addEventListener('click', doSaveProject);
document.getElementById('btn-save-project').addEventListener('click', doSaveProject);
document.getElementById('btn-new-project').addEventListener('click', () => {
  if (!confirm('Start a new blank project?')) return;
  currentProjectId = null;
  loadGarment('tshirt');
  buildGarmentGrid(document.getElementById('garment-grid'), GARMENT_KINDS, 'tshirt', pickGarment);
  bodyColor = '#4a7c59';
  document.getElementById('garment-color').value = bodyColor;
  document.getElementById('garment-color-val').textContent = bodyColor;
  currentSize = 'M';
  document.getElementById('size-select').value = 'M';
  activeFace = 'front';
  refreshLayers();
  refreshSelectedPanel();
  refreshDims();
  refreshFaceChip();
  scheduleMockup();
  undoStack.length = 0;
  redoStack.length = 0;
  toast('New project');
  refreshProjectList();
});

// Auto-save reminder: save on Ctrl+S
document.addEventListener('keydown', (e) => {
  if ((e.ctrlKey || e.metaKey) && e.key === 's') {
    e.preventDefault();
    doSaveProject();
  }
});

function stamp() {
  const d = new Date();
  return `${d.getFullYear()}${String(d.getMonth()+1).padStart(2,'0')}${String(d.getDate()).padStart(2,'0')}-${String(d.getHours()).padStart(2,'0')}${String(d.getMinutes()).padStart(2,'0')}`;
}

// Initial state
refreshDims();
refreshSelectedPanel();
refreshProjectList();
