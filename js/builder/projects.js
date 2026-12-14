// Project persistence — save / load / delete designs in IndexedDB.

const DB_NAME = 'kings-design';
const DB_VERSION = 1;
const STORE = 'projects';

function openDB() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE)) {
        db.createObjectStore(STORE, { keyPath: 'id' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export async function saveProject(project) {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE, 'readwrite');
    tx.objectStore(STORE).put(project);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export async function loadProject(id) {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE, 'readonly');
    const req = tx.objectStore(STORE).get(id);
    req.onsuccess = () => resolve(req.result || null);
    req.onerror = () => reject(req.error);
  });
}

export async function listProjects() {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE, 'readonly');
    const req = tx.objectStore(STORE).getAll();
    req.onsuccess = () => resolve(req.result || []);
    req.onerror = () => reject(req.error);
  });
}

export async function deleteProject(id) {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE, 'readwrite');
    tx.objectStore(STORE).delete(id);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

// Serialize the current design state into a storable object.
// Images are stored as data URLs.
export function serializeDesign({ garmentKind, bodyColor, activeFace, size, artState }) {
  const faces = {};
  for (const f of ['front', 'back', 'left', 'right']) {
    faces[f] = (artState[f] || []).map(l => {
      const copy = { ...l };
      if (copy.image && copy.image.src) {
        copy._imageSrc = copy.image.src;
        delete copy.image;
      }
      return copy;
    });
  }
  return {
    id: Date.now().toString(36) + Math.random().toString(36).slice(2, 6),
    name: 'Untitled',
    garmentKind,
    bodyColor,
    activeFace,
    size: size || 'M',
    faces,
    createdAt: Date.now(),
    updatedAt: Date.now(),
  };
}

// Restore images from data URLs.
export async function deserializeLayers(faceLayers) {
  const result = {};
  for (const f of ['front', 'back', 'left', 'right']) {
    result[f] = [];
    for (const l of (faceLayers[f] || [])) {
      const copy = { ...l };
      if (copy._imageSrc) {
        try {
          copy.image = await loadImg(copy._imageSrc);
        } catch { continue; }
        delete copy._imageSrc;
      }
      result[f].push(copy);
    }
  }
  return result;
}

function loadImg(src) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = reject;
    img.src = src;
  });
}
