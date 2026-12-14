// Artwork layer system — each face has an ordered list of layers (images or text).
// Layers are rendered into the face's offscreen canvas every time they change.

let layerIdCounter = 1;

export function createArtworkStore(garment) {
  const state = {
    front: [], back: [], left: [], right: [],
    selectedId: null,
    activeFace: 'front',
  };

  function addLayer(face, layer) {
    layer.id = `L${layerIdCounter++}`;
    state[face].push(layer);
    state.selectedId = layer.id;
    repaint(face);
    return layer;
  }

  function removeLayer(face, id) {
    state[face] = state[face].filter(l => l.id !== id);
    if (state.selectedId === id) state.selectedId = null;
    repaint(face);
  }

  function getLayer(id) {
    for (const f of ['front','back','left','right']) {
      const l = state[f].find(x => x.id === id);
      if (l) return { face: f, layer: l };
    }
    return null;
  }

  function updateLayer(id, patch) {
    const found = getLayer(id);
    if (!found) return;
    Object.assign(found.layer, patch);
    repaint(found.face);
  }

  function duplicateLayer(id) {
    const found = getLayer(id);
    if (!found) return;
    const copy = { ...found.layer, x: found.layer.x + 6, y: found.layer.y + 6 };
    delete copy.id;
    return addLayer(found.face, copy);
  }

  function repaint(face) {
    const canvas = garment.faces[face].canvas;
    const ctx = canvas.getContext('2d');
    const W = canvas.width, H = canvas.height;
    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, W, H);
    ctx.restore();

    for (const layer of state[face]) drawLayer(ctx, layer, W, H);
    garment.markFaceDirty(face);
  }

  function repaintAll() {
    for (const f of ['front','back','left','right']) repaint(f);
  }

  return {
    state,
    addLayer, removeLayer, updateLayer, duplicateLayer, getLayer, repaint, repaintAll,
    listFace(face) { return state[face]; },
    selected() { return state.selectedId ? getLayer(state.selectedId) : null; },
    select(id) { state.selectedId = id; },
    reset() {
      for (const f of ['front','back','left','right']) state[f] = [];
      state.selectedId = null;
      repaintAll();
    },
  };
}

function drawLayer(ctx, layer, W, H) {
  // layer: { type: 'image' | 'text', x, y (as % -100..100), scale (%), rotation (deg), tint, tintOn, halftone, image? / text / font / fontColor / fontSize }
  const cx = W / 2 + (layer.x / 100) * (W / 2);
  const cy = H / 2 + (layer.y / 100) * (H / 2);

  ctx.save();
  ctx.translate(cx, cy);
  ctx.rotate((layer.rotation || 0) * Math.PI / 180);

  if (layer.type === 'image' && layer.image) {
    const img = layer.image;
    const scaleFactor = (layer.scale || 40) / 100;  // 40% default
    const baseMax = W * 0.7;                        // max drawn side at 100%
    let w, h;
    if (img.width >= img.height) {
      w = baseMax * scaleFactor;
      h = w * (img.height / img.width);
    } else {
      h = baseMax * scaleFactor;
      w = h * (img.width / img.height);
    }

    // Draw via offscreen for effects
    if (layer.tintOn || (layer.halftone || 0) > 0) {
      const off = getOffscreen(Math.ceil(w), Math.ceil(h));
      const octx = off.getContext('2d');
      octx.clearRect(0, 0, off.width, off.height);
      octx.drawImage(img, 0, 0, off.width, off.height);

      if (layer.tintOn) {
        octx.globalCompositeOperation = 'source-in';
        octx.fillStyle = layer.tint || '#ffffff';
        octx.fillRect(0, 0, off.width, off.height);
        octx.globalCompositeOperation = 'source-over';
      }

      if ((layer.halftone || 0) > 0) applyHalftone(off, layer.halftone);

      ctx.drawImage(off, -w/2, -h/2, w, h);
    } else {
      ctx.drawImage(img, -w/2, -h/2, w, h);
    }
  } else if (layer.type === 'text') {
    const fontSize = Math.round(W * 0.08 * ((layer.scale || 40) / 40));
    ctx.font = `${layer.fontWeight || 700} ${fontSize}px ${layer.font || 'Arial, sans-serif'}`;
    ctx.fillStyle = layer.fontColor || '#ffffff';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';

    if ((layer.halftone || 0) > 0) {
      // Rasterize text into offscreen then halftone
      const mw = ctx.measureText(layer.text || '').width;
      const off = getOffscreen(Math.ceil(mw + 20), fontSize * 1.5);
      const octx = off.getContext('2d');
      octx.font = ctx.font;
      octx.fillStyle = ctx.fillStyle;
      octx.textAlign = 'center';
      octx.textBaseline = 'middle';
      octx.fillText(layer.text || '', off.width/2, off.height/2);
      applyHalftone(off, layer.halftone);
      ctx.drawImage(off, -off.width/2, -off.height/2);
    } else {
      ctx.fillText(layer.text || '', 0, 0);
    }
  }

  ctx.restore();
}

let _off = null;
function getOffscreen(w, h) {
  if (!_off) _off = document.createElement('canvas');
  _off.width = w; _off.height = h;
  return _off;
}

function applyHalftone(canvas, dotSize) {
  const ctx = canvas.getContext('2d');
  const W = canvas.width, H = canvas.height;
  const src = ctx.getImageData(0, 0, W, H);
  const data = src.data;
  const step = Math.max(2, Math.round(dotSize));
  const out = ctx.createImageData(W, H);
  // Clear out
  for (let i = 3; i < out.data.length; i += 4) out.data[i] = 0;

  for (let y = 0; y < H; y += step) {
    for (let x = 0; x < W; x += step) {
      let r = 0, g = 0, b = 0, a = 0, n = 0;
      const ys = Math.min(y + step, H), xs = Math.min(x + step, W);
      for (let yy = y; yy < ys; yy++) {
        for (let xx = x; xx < xs; xx++) {
          const i = (yy * W + xx) * 4;
          r += data[i]; g += data[i+1]; b += data[i+2]; a += data[i+3];
          n++;
        }
      }
      r/=n; g/=n; b/=n; a/=n;
      if (a < 10) continue;
      const lum = (0.299*r + 0.587*g + 0.114*b) / 255;
      const coverage = Math.pow(a/255, 0.8);      // alpha weight
      const radius = (step * 0.55) * coverage * (lum < 0.08 ? 1 : (1 - lum) * 0.95 + 0.05);
      if (radius < 0.3) continue;
      drawDot(out, x + step/2, y + step/2, radius, r, g, b, a);
    }
  }
  ctx.putImageData(out, 0, 0);
}

function drawDot(imgData, cx, cy, r, R, G, B, A) {
  const W = imgData.width, H = imgData.height;
  const minX = Math.max(0, Math.floor(cx - r));
  const maxX = Math.min(W - 1, Math.ceil(cx + r));
  const minY = Math.max(0, Math.floor(cy - r));
  const maxY = Math.min(H - 1, Math.ceil(cy + r));
  const r2 = r * r;
  for (let y = minY; y <= maxY; y++) {
    for (let x = minX; x <= maxX; x++) {
      const dx = x - cx, dy = y - cy;
      if (dx*dx + dy*dy <= r2) {
        const i = (y * W + x) * 4;
        imgData.data[i] = R;
        imgData.data[i+1] = G;
        imgData.data[i+2] = B;
        imgData.data[i+3] = A;
      }
    }
  }
}

// Remove white / light backgrounds from an image
export function removeBackground(img, tolerance = 40) {
  const c = document.createElement('canvas');
  c.width = img.width; c.height = img.height;
  const ctx = c.getContext('2d');
  ctx.drawImage(img, 0, 0);
  const d = ctx.getImageData(0, 0, c.width, c.height);
  for (let i = 0; i < d.data.length; i += 4) {
    const r = d.data[i], g = d.data[i+1], b = d.data[i+2];
    if (r > 255 - tolerance && g > 255 - tolerance && b > 255 - tolerance) {
      d.data[i+3] = 0;
    }
  }
  ctx.putImageData(d, 0, 0);
  return new Promise(res => {
    const out = new Image();
    out.onload = () => res(out);
    out.src = c.toDataURL('image/png');
  });
}

// Convert a loaded Image to a high-contrast silhouette (used by "Vectorize")
export function vectorizeImage(img, threshold = 128) {
  const c = document.createElement('canvas');
  c.width = img.width; c.height = img.height;
  const ctx = c.getContext('2d');
  ctx.drawImage(img, 0, 0);
  const d = ctx.getImageData(0, 0, c.width, c.height);
  for (let i = 0; i < d.data.length; i += 4) {
    const lum = 0.299*d.data[i] + 0.587*d.data[i+1] + 0.114*d.data[i+2];
    const a = d.data[i+3];
    if (a < 10 || lum > threshold) {
      d.data[i+3] = 0;
    } else {
      d.data[i] = 255; d.data[i+1] = 255; d.data[i+2] = 255;
      d.data[i+3] = 255;
    }
  }
  ctx.putImageData(d, 0, 0);
  return new Promise(res => {
    const out = new Image();
    out.onload = () => res(out);
    out.src = c.toDataURL('image/png');
  });
}

export function loadImage(fileOrUrl) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = reject;
    if (typeof fileOrUrl === 'string') {
      img.src = fileOrUrl;
    } else {
      const reader = new FileReader();
      reader.onload = e => { img.src = e.target.result; };
      reader.onerror = reject;
      reader.readAsDataURL(fileOrUrl);
    }
  });
}
