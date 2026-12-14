import * as THREE from 'three';

// One body mesh per garment. Sleeves are integrated into the silhouette (not
// separate meshes), so the shirt reads as one piece of fabric.
// Each garment has 4 print faces: front, back, left (sleeve), right (sleeve).
// All four composite into a single 2:1 atlas texture on the body:
//   U [0.00, 0.50]  → front (incl. integrated sleeve regions)
//   U [0.50, 1.00]  → back  (mirrored)
// Sleeve faces overlay the front atlas at a computed sleeve region rect.

const TEX_W = 2048;
const BODY_DEPTH = 0.18;

function makeCanvas(w, h) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  const ctx = c.getContext('2d');
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  return c;
}

function makeTexture(canvas) {
  const t = new THREE.CanvasTexture(canvas);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  t.needsUpdate = true;
  return t;
}

// ------------ Fabric normal map (procedural micro-weave) ------------
function makeFabricNormalMap(size = 256) {
  const data = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const i = (y * size + x) * 4;
      // Cross-hatch weave: alternate warp/weft influence + noise
      const warp = Math.sin((x / size) * Math.PI * 64) * 0.15;
      const weft = Math.sin((y / size) * Math.PI * 64) * 0.15;
      const noise = (Math.random() - 0.5) * 0.3;
      const nx = warp + noise * 0.4;
      const ny = weft + noise * 0.4;
      data[i]     = Math.max(0, Math.min(255, 128 + nx * 90));
      data[i + 1] = Math.max(0, Math.min(255, 128 + ny * 90));
      data[i + 2] = 255;
      data[i + 3] = 255;
    }
  }
  const tex = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(10, 10);
  tex.needsUpdate = true;
  return tex;
}
let FABRIC_NORMAL = null;
function fabricNormal() {
  if (!FABRIC_NORMAL) FABRIC_NORMAL = makeFabricNormalMap(256);
  return FABRIC_NORMAL;
}

// --- Procedural baked shading painted into the atlas ---
// Light is upper-left: right side + underarms + hem darker; chest + left shoulder brighter.

function makeShirtMapper(w, h, dims) {
  const minX = -dims.sleeveTipX - 0.05;
  const maxX =  dims.sleeveTipX + 0.05;
  const minY = dims.hemY - 0.08;
  const maxY = dims.shoulderY + 0.18;
  const sx = w / (maxX - minX);
  const sy = h / (maxY - minY);
  return {
    px: (x) => (x - minX) * sx,
    py: (y) => h - (y - minY) * sy,       // canvas Y is flipped
    scale: Math.min(sx, sy),
  };
}

function paintShirtShading(ctx, w, h, dims, { isBack = false } = {}) {
  const m = makeShirtMapper(w, h, dims);

  // 1. Big radial chest highlight (upper-left biased for front, centered for back)
  {
    const cx = isBack ? m.px(0) : m.px(-0.22);
    const cy = m.py(dims.shoulderY - 0.5);
    const g = ctx.createRadialGradient(cx, cy, 0, cx, cy, w * 0.42);
    g.addColorStop(0, isBack ? 'rgba(255,255,255,0.09)' : 'rgba(255,255,255,0.20)');
    g.addColorStop(0.5, isBack ? 'rgba(255,255,255,0.04)' : 'rgba(255,255,255,0.09)');
    g.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, w, h);
  }

  // 2. Horizontal vignette: right side much darker
  {
    const g = ctx.createLinearGradient(0, 0, w, 0);
    g.addColorStop(0, isBack ? 'rgba(0,0,0,0.10)' : 'rgba(0,0,0,0.05)');
    g.addColorStop(0.35, 'rgba(0,0,0,0)');
    g.addColorStop(1, 'rgba(0,0,0,0.30)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, w, h);
  }

  // 3. Hem shadow (bottom dark falloff)
  {
    const y0 = m.py(dims.hemY + 0.5);
    const y1 = m.py(dims.hemY - 0.02);
    const g = ctx.createLinearGradient(0, y0, 0, y1);
    g.addColorStop(0, 'rgba(0,0,0,0)');
    g.addColorStop(1, 'rgba(0,0,0,0.30)');
    ctx.fillStyle = g;
    ctx.fillRect(0, y0, w, y1 - y0);
  }

  // 4. Underarm pockets (both sides)
  for (const side of [-1, 1]) {
    const ax = m.px(side * (dims.waistX - 0.05));
    const ay = m.py(dims.underarmY - 0.12);
    const r = w * 0.13;
    const g = ctx.createRadialGradient(ax, ay, 0, ax, ay, r);
    g.addColorStop(0, side > 0 ? 'rgba(0,0,0,0.55)' : 'rgba(0,0,0,0.40)');
    g.addColorStop(0.55, 'rgba(0,0,0,0.18)');
    g.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = g;
    ctx.fillRect(ax - r, ay - r, r * 2, r * 2);
  }

  // 5. Collar ring shadow
  {
    const cx = m.px(0);
    const cy = m.py(dims.shoulderY - 0.02);
    const rIn = w * 0.025, rOut = w * 0.09;
    const g = ctx.createRadialGradient(cx, cy, rIn, cx, cy, rOut);
    g.addColorStop(0, 'rgba(0,0,0,0.40)');
    g.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = g;
    ctx.fillRect(cx - rOut, cy - rOut, rOut * 2, rOut * 2);
  }

  // 6. Sleeve cuff shading (both sides)
  for (const side of [-1, 1]) {
    const ex = m.px(side * dims.sleeveTipX);
    const ey = m.py(dims.sleeveTipY + 0.05);
    const by = m.py(dims.sleeveHemY - 0.05);
    const r = w * 0.05;
    const g = ctx.createRadialGradient(ex, (ey + by) / 2, 0, ex, (ey + by) / 2, r);
    g.addColorStop(0, 'rgba(0,0,0,0.35)');
    g.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = g;
    ctx.fillRect(ex - r, Math.min(ey, by) - r, r * 2, Math.abs(by - ey) + r * 2);
  }

  // 7. Shoulder yoke subtle highlight (rim across top of shoulder)
  {
    const g = ctx.createLinearGradient(0, m.py(dims.shoulderY + 0.05), 0, m.py(dims.shoulderY - 0.25));
    g.addColorStop(0, 'rgba(255,255,255,0.07)');
    g.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, m.py(dims.shoulderY + 0.05), w, m.py(dims.shoulderY - 0.25) - m.py(dims.shoulderY + 0.05));
  }
}

function paintWrinkles(ctx, w, h, dims, { isBack = false } = {}) {
  const m = makeShirtMapper(w, h, dims);
  const lw = Math.max(2, w * 0.0025);

  // Diagonal armpit folds — curved from armpit toward chest center
  ctx.strokeStyle = 'rgba(0,0,0,0.14)';
  ctx.lineWidth = lw;
  for (const side of [-1, 1]) {
    for (let i = 0; i < 3; i++) {
      const off = i * 0.05;
      ctx.beginPath();
      ctx.moveTo(m.px(side * (dims.waistX - 0.05)), m.py(dims.underarmY - 0.08 - off));
      ctx.quadraticCurveTo(
        m.px(side * (dims.waistX * 0.45)), m.py(dims.underarmY - 0.25 - off),
        m.px(side * 0.08), m.py(dims.underarmY - 0.50 - off)
      );
      ctx.stroke();
    }
  }

  // Bottom hem gather lines
  ctx.strokeStyle = 'rgba(0,0,0,0.10)';
  ctx.lineWidth = lw * 0.8;
  for (let i = 0; i < 4; i++) {
    const y = m.py(dims.hemY + 0.04 + i * 0.03);
    ctx.beginPath();
    ctx.moveTo(m.px(-dims.waistX + 0.1), y);
    ctx.bezierCurveTo(
      m.px(-dims.waistX * 0.4), y - 4 - i,
      m.px(dims.waistX * 0.4), y - 4 - i,
      m.px(dims.waistX - 0.1), y
    );
    ctx.stroke();
  }

  // A couple of soft vertical drape lines down the torso
  ctx.strokeStyle = 'rgba(0,0,0,0.07)';
  ctx.lineWidth = lw * 1.2;
  for (const xOff of [-0.35, 0.3]) {
    ctx.beginPath();
    const yTop = m.py(dims.underarmY - 0.15);
    const yBot = m.py(dims.hemY + 0.2);
    ctx.moveTo(m.px(xOff), yTop);
    ctx.quadraticCurveTo(m.px(xOff + 0.05), (yTop + yBot) / 2, m.px(xOff - 0.02), yBot);
    ctx.stroke();
  }

  // Collar edge highlight (thin bright line below neckline)
  if (!isBack) {
    ctx.strokeStyle = 'rgba(255,255,255,0.14)';
    ctx.lineWidth = lw * 0.6;
    const cx = m.px(0);
    const cy = m.py(dims.shoulderY - 0.09);
    ctx.beginPath();
    ctx.ellipse(cx, cy, w * 0.045, w * 0.018, 0, Math.PI * 0.05, Math.PI * 0.95);
    ctx.stroke();
  }
}

function paintGrain(ctx, w, h, strength = 0.06) {
  const nSize = 128;
  const n = document.createElement('canvas');
  n.width = n.height = nSize;
  const nctx = n.getContext('2d');
  const id = nctx.createImageData(nSize, nSize);
  for (let i = 0; i < id.data.length; i += 4) {
    const v = Math.floor(80 + Math.random() * 176);
    id.data[i] = v; id.data[i + 1] = v; id.data[i + 2] = v; id.data[i + 3] = 255;
  }
  nctx.putImageData(id, 0, 0);
  const pat = ctx.createPattern(n, 'repeat');
  ctx.save();
  ctx.globalAlpha = strength;
  ctx.globalCompositeOperation = 'overlay';
  ctx.fillStyle = pat;
  ctx.fillRect(0, 0, w, h);
  ctx.restore();
}

// ------------ Silhouette builders (smooth bezier curves) ------------

function buildTeeSilhouette(opts) {
  const o = Object.assign({
    neckW: 0.2,
    neckDepth: 0.14,
    neckShape: 'crew',          // 'crew' | 'polo' | 'v'
    shoulderW: 1.0,
    shoulderY: 1.15,
    sleeveLen: 0.6,             // short-sleeve length
    sleeveAngle: 0.32,          // rad from horizontal, downward
    sleeveHemW: 0.42,
    underarmY: 0.45,
    sideCurve: 0.06,            // inward curve at waist
    waistX: 0.84,
    hemY: -1.35,
    longSleeve: false,
  }, opts || {});

  // Long sleeve extends to roughly wrist-length.
  const slAct = o.longSleeve ? 1.55 : o.sleeveLen;
  const shoulderTipX = o.shoulderW;
  const shoulderTipY = o.shoulderY - 0.04;
  const sleeveTipX = shoulderTipX + slAct * Math.cos(o.sleeveAngle);
  const sleeveTipY = shoulderTipY - slAct * Math.sin(o.sleeveAngle);
  const sleeveHemX = sleeveTipX - o.sleeveHemW * Math.sin(o.sleeveAngle);
  const sleeveHemY = sleeveTipY - o.sleeveHemW * Math.cos(o.sleeveAngle);

  const s = new THREE.Shape();

  // Start at left-neck top
  s.moveTo(-o.neckW, o.shoulderY);
  // Shoulder slope out to shoulder tip
  s.quadraticCurveTo(-o.shoulderW * 0.55, o.shoulderY + 0.02, -shoulderTipX, shoulderTipY);
  // Outer sleeve curve to tip (slight bow outward)
  s.bezierCurveTo(
    -(shoulderTipX + slAct * 0.35), shoulderTipY - slAct * 0.15,
    -(sleeveTipX - 0.05), sleeveTipY + 0.15,
    -sleeveTipX, sleeveTipY
  );
  // Sleeve cuff (straight)
  s.lineTo(-sleeveHemX, sleeveHemY);
  // Inside of sleeve, curve to underarm
  s.bezierCurveTo(
    -(shoulderTipX * 0.8 + slAct * 0.15), sleeveHemY + 0.05,
    -o.waistX - 0.15, o.underarmY + 0.18,
    -o.waistX, o.underarmY
  );
  // Body side with gentle waist taper
  s.bezierCurveTo(
    -o.waistX + o.sideCurve * 0.4, (o.underarmY + o.hemY) * 0.55,
    -o.waistX - o.sideCurve, (o.underarmY + o.hemY) * 0.35,
    -o.waistX, o.hemY + 0.12
  );
  // Hem rounded corner
  s.quadraticCurveTo(-o.waistX + 0.02, o.hemY, -o.waistX + 0.14, o.hemY);
  // Bottom hem
  s.lineTo(o.waistX - 0.14, o.hemY);
  // Hem rounded corner right
  s.quadraticCurveTo(o.waistX - 0.02, o.hemY, o.waistX, o.hemY + 0.12);
  // Body side up (mirror)
  s.bezierCurveTo(
    o.waistX + o.sideCurve, (o.underarmY + o.hemY) * 0.35,
    o.waistX - o.sideCurve * 0.4, (o.underarmY + o.hemY) * 0.55,
    o.waistX, o.underarmY
  );
  // Inside of right sleeve to underarm
  s.bezierCurveTo(
    o.waistX + 0.15, o.underarmY + 0.18,
    (shoulderTipX * 0.8 + slAct * 0.15), sleeveHemY + 0.05,
    sleeveHemX, sleeveHemY
  );
  // Right sleeve cuff
  s.lineTo(sleeveTipX, sleeveTipY);
  // Outer right sleeve back to shoulder
  s.bezierCurveTo(
    (sleeveTipX - 0.05), sleeveTipY + 0.15,
    (shoulderTipX + slAct * 0.35), shoulderTipY - slAct * 0.15,
    shoulderTipX, shoulderTipY
  );
  // Shoulder slope to neck
  s.quadraticCurveTo(o.shoulderW * 0.55, o.shoulderY + 0.02, o.neckW, o.shoulderY);
  // Neckline
  if (o.neckShape === 'v') {
    s.lineTo(0, o.shoulderY - o.neckDepth * 2.2);
    s.lineTo(-o.neckW, o.shoulderY);
  } else if (o.neckShape === 'polo') {
    // flat-bottom with small opening
    s.lineTo(o.neckW * 0.5, o.shoulderY - o.neckDepth * 0.4);
    s.lineTo(0, o.shoulderY - o.neckDepth * 2.0);
    s.lineTo(-o.neckW * 0.5, o.shoulderY - o.neckDepth * 0.4);
    s.lineTo(-o.neckW, o.shoulderY);
  } else {
    s.bezierCurveTo(
      o.neckW * 0.55, o.shoulderY - o.neckDepth * 1.6,
      -o.neckW * 0.55, o.shoulderY - o.neckDepth * 1.6,
      -o.neckW, o.shoulderY
    );
  }

  // Also return key dims for sleeve region UV calc
  return {
    shape: s,
    dims: {
      shoulderTipX, shoulderTipY,
      sleeveTipX, sleeveTipY,
      sleeveHemX, sleeveHemY,
      shoulderY: o.shoulderY,
      waistX: o.waistX,
      hemY: o.hemY,
      underarmY: o.underarmY,
    },
  };
}

const KIND_OPTS = {
  tshirt:     () => buildTeeSilhouette({}),
  hoodie:     () => buildTeeSilhouette({ shoulderW: 1.08, waistX: 0.95, hemY: -1.42, neckW: 0.22, neckDepth: 0.16, sleeveLen: 0.65 }),
  longsleeve: () => buildTeeSilhouette({ longSleeve: true, sleeveAngle: 0.28 }),
  polo:       () => buildTeeSilhouette({ neckShape: 'polo', neckDepth: 0.18, neckW: 0.15 }),
  jersey:     () => buildTeeSilhouette({ shoulderW: 1.1, waistX: 0.95, neckShape: 'v', neckW: 0.22, neckDepth: 0.17 }),
  tanktop:    () => buildTeeSilhouette({ sleeveLen: 0, shoulderW: 0.72, neckW: 0.26, neckDepth: 0.20, waistX: 0.78 }),
  crewneck:   () => buildTeeSilhouette({ shoulderW: 1.12, waistX: 1.0, hemY: -1.38, sleeveLen: 0.68, neckW: 0.19, neckDepth: 0.12, sideCurve: 0.02 }),
  vneck:      () => buildTeeSilhouette({ neckShape: 'v', neckDepth: 0.22, neckW: 0.20 }),
};

export const GARMENT_KINDS = [
  { id: 'tshirt',     name: 'T-shirt' },
  { id: 'hoodie',     name: 'Hoodie' },
  { id: 'longsleeve', name: 'Long sleeve' },
  { id: 'polo',       name: 'Polo' },
  { id: 'jersey',     name: 'Jersey' },
  { id: 'tanktop',    name: 'Tank top' },
  { id: 'crewneck',   name: 'Crewneck' },
  { id: 'vneck',      name: 'V-neck tee' },
];

// Size grading: print area multipliers per size
export const SIZES = ['XS', 'S', 'M', 'L', 'XL', '2XL', '3XL'];
const SIZE_SCALE = { XS: 0.85, S: 0.92, M: 1.0, L: 1.08, XL: 1.15, '2XL': 1.22, '3XL': 1.30 };

export function getScaledPrintAreas(kind, size) {
  const base = {
    front: { width_mm: 320, height_mm: 420 },
    back:  { width_mm: 320, height_mm: 420 },
    left:  { width_mm:  90, height_mm: 180 },
    right: { width_mm:  90, height_mm: 180 },
  };
  if (kind === 'tanktop') {
    base.left =  { width_mm: 20, height_mm: 40 };
    base.right = { width_mm: 20, height_mm: 40 };
  }
  const s = SIZE_SCALE[size] || 1;
  for (const f of Object.keys(base)) {
    base[f].width_mm = Math.round(base[f].width_mm * s);
    base[f].height_mm = Math.round(base[f].height_mm * s);
  }
  return base;
}

// Curves the body so front/back are gently domed outward (chest / shoulderblades).
function dome(geom, depth) {
  geom.computeBoundingBox();
  const bb = geom.boundingBox;
  const sx = (bb.max.x - bb.min.x);
  const sy = (bb.max.y - bb.min.y);
  const pos = geom.attributes.position;
  const zMax = bb.max.z, zMin = bb.min.z;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
    const nx = (x - (bb.min.x + sx / 2)) / (sx / 2);   // -1..1
    const ny = (y - bb.min.y) / sy;                    //  0..1
    // emphasize chest area; dampen at hem and shoulder tips
    const yFactor = Math.sin(Math.max(0, Math.min(1, ny)) * Math.PI);  // 0..1..0
    const xFactor = Math.max(0, 1 - nx * nx);
    const bulge = xFactor * yFactor;
    if (z >= zMax - 0.001) {
      pos.setZ(i, z + bulge * 0.14);          // front chest
    } else if (z <= zMin + 0.001) {
      pos.setZ(i, z - bulge * 0.10);          // back (slightly less)
    }
  }
  pos.needsUpdate = true;
  geom.computeVertexNormals();
}

function remapUVs(geom) {
  geom.computeBoundingBox();
  const bb = geom.boundingBox;
  const sx = bb.max.x - bb.min.x;
  const sy = bb.max.y - bb.min.y;
  const zMax = bb.max.z, zMin = bb.min.z;
  const frontThresh = zMax - (zMax - zMin) * 0.30;  // front face band
  const backThresh  = zMin + (zMax - zMin) * 0.30;
  const pos = geom.attributes.position;
  const uv = geom.attributes.uv;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
    const u = (x - bb.min.x) / sx;
    const v = (y - bb.min.y) / sy;
    if (z >= frontThresh) {
      uv.setXY(i, u * 0.5, v);            // front → left half
    } else if (z <= backThresh) {
      uv.setXY(i, 1 - u * 0.5, v);        // back → right half mirrored
    } else {
      // Side rim: map to vertical midline so it inherits a neutral pixel
      uv.setXY(i, 0.5, v);
    }
  }
  uv.needsUpdate = true;
}

// Compute the sleeve print-region rect (in body-atlas pixel coords, front half)
// from the silhouette dims. Returns left and right sleeve rects.
function computeSleeveRegions(dims, geomBB, atlasW, atlasH) {
  // Atlas front half spans U:0..0.5 in texture, which is x = 0..(atlasW/2) in pixels.
  const sx = geomBB.max.x - geomBB.min.x;
  const sy = geomBB.max.y - geomBB.min.y;

  const uOf = (x) => ((x - geomBB.min.x) / sx) * (atlasW / 2);      // front-half pixel
  const vOf = (y) => (1 - (y - geomBB.min.y) / sy) * atlasH;        // image Y is flipped

  // Left sleeve: between sleeve tip and underarm/waist, between sleeve tip Y and shoulder Y
  const lx0 = uOf(-dims.sleeveTipX);
  const lx1 = uOf(-dims.waistX - 0.02);
  const ly0 = vOf(dims.shoulderY - 0.02);        // top
  const ly1 = vOf(dims.sleeveHemY - 0.02);        // bottom
  // Right sleeve
  const rx0 = uOf(dims.waistX + 0.02);
  const rx1 = uOf(dims.sleeveTipX);
  const ry0 = vOf(dims.shoulderY - 0.02);
  const ry1 = vOf(dims.sleeveHemY - 0.02);

  return {
    left:  { x: lx0, y: ly0, w: Math.max(0, lx1 - lx0), h: Math.max(0, ly1 - ly0) },
    right: { x: rx0, y: ry0, w: Math.max(0, rx1 - rx0), h: Math.max(0, ry1 - ry0) },
  };
}

// Simple wire hanger above the garment
function makeHanger() {
  const g = new THREE.Group();
  const matHang = new THREE.MeshStandardMaterial({ color: '#c8cfdc', metalness: 0.8, roughness: 0.35 });

  // Horizontal bar (triangular hanger)
  const bar = new THREE.Mesh(
    new THREE.CylinderGeometry(0.025, 0.025, 1.6, 12),
    matHang
  );
  bar.rotation.z = Math.PI / 2;
  bar.position.y = 1.18;
  g.add(bar);

  // Angled left arm
  const armL = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.025, 1.1, 12), matHang);
  armL.position.set(-0.4, 1.33, 0);
  armL.rotation.z = -0.55;
  g.add(armL);

  // Angled right arm
  const armR = armL.clone();
  armR.position.x = 0.4;
  armR.rotation.z = 0.55;
  g.add(armR);

  // Hook
  const hookShape = new THREE.Shape();
  hookShape.absarc(0, 0, 0.1, -Math.PI * 0.85, Math.PI * 0.15, false);
  const hookPath = new THREE.CurvePath();
  const hookPts = [];
  for (let i = 0; i <= 24; i++) {
    const t = -Math.PI * 0.85 + (Math.PI * 1.0) * (i / 24);
    hookPts.push(new THREE.Vector3(Math.cos(t) * 0.10, Math.sin(t) * 0.10, 0));
  }
  const hookCurve = new THREE.CatmullRomCurve3(hookPts);
  const hookGeom = new THREE.TubeGeometry(hookCurve, 24, 0.022, 8, false);
  const hook = new THREE.Mesh(hookGeom, matHang);
  hook.position.set(0, 1.78, 0);
  g.add(hook);

  // Vertical stem to center of bar
  const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.022, 0.45, 12), matHang);
  stem.position.set(0, 1.5, 0);
  g.add(stem);

  g.traverse(o => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
  return g;
}

export function buildGarment(kind) {
  const spec = GARMENT_KINDS.find(g => g.id === kind) || GARMENT_KINDS[0];
  const { shape, dims } = KIND_OPTS[spec.id]();

  // ---- Canvases ----
  const atlasW = TEX_W * 2, atlasH = TEX_W;         // 4096 x 2048
  const atlasCanvas = makeCanvas(atlasW, atlasH);
  const frontCanvas = makeCanvas(TEX_W, TEX_W);     // user paints here for FRONT
  const backCanvas  = makeCanvas(TEX_W, TEX_W);     // for BACK
  const leftCanvas  = makeCanvas(TEX_W, TEX_W);     // for LEFT sleeve
  const rightCanvas = makeCanvas(TEX_W, TEX_W);     // for RIGHT sleeve

  const faces = {
    front: { canvas: frontCanvas, label: 'Front' },
    back:  { canvas: backCanvas,  label: 'Back' },
    left:  { canvas: leftCanvas,  label: 'Left sleeve' },
    right: { canvas: rightCanvas, label: 'Right sleeve' },
  };

  // ---- Geometry ----
  const bodyGeom = new THREE.ExtrudeGeometry(shape, {
    depth: BODY_DEPTH,
    bevelEnabled: true,
    bevelThickness: 0.04,
    bevelSize: 0.03,
    bevelOffset: 0,
    bevelSegments: 3,
    curveSegments: 40,
  });
  bodyGeom.center();
  dome(bodyGeom, BODY_DEPTH);
  remapUVs(bodyGeom);
  bodyGeom.computeBoundingBox();
  const geomBB = bodyGeom.boundingBox.clone();

  // Sleeve regions in atlas pixel space (front half)
  const sleeveRegions = computeSleeveRegions(dims, geomBB, atlasW, atlasH);

  let currentBodyColor = '#1a1a1a';

  function paintFaceBase(ctx, offsetX, halfW, h, isBack) {
    // Base color fill
    ctx.save();
    ctx.setTransform(1, 0, 0, 1, offsetX, 0);
    ctx.fillStyle = currentBodyColor;
    ctx.fillRect(0, 0, halfW, h);

    // Light / shadow baked in (face-local pixel coords)
    paintShirtShading(ctx, halfW, h, dims, { isBack });
    paintGrain(ctx, halfW, h, 0.06);
    paintWrinkles(ctx, halfW, h, dims, { isBack });
    ctx.restore();
  }

  function compositeAtlas() {
    const ctx = atlasCanvas.getContext('2d');
    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, atlasW, atlasH);
    ctx.restore();

    const halfW = atlasW / 2;

    // --- FRONT half (pixels 0..halfW) ---
    paintFaceBase(ctx, 0, halfW, atlasH, false);
    // Draw user front artwork
    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.drawImage(frontCanvas, 0, 0, halfW, atlasH);
    ctx.restore();
    // Sleeve print overlays on the front atlas at their region rects
    const lr = sleeveRegions.left;
    const rr = sleeveRegions.right;
    if (lr.w > 0 && lr.h > 0) {
      ctx.drawImage(leftCanvas,  lr.x, lr.y, lr.w, lr.h);
    }
    if (rr.w > 0 && rr.h > 0) {
      ctx.drawImage(rightCanvas, rr.x, rr.y, rr.w, rr.h);
    }

    // --- BACK half (pixels halfW..atlasW), unmirrored; UVs sample it mirrored ---
    paintFaceBase(ctx, halfW, halfW, atlasH, true);
    ctx.save();
    ctx.setTransform(1, 0, 0, 1, halfW, 0);
    ctx.drawImage(backCanvas, 0, 0, halfW, atlasH);
    ctx.restore();

    atlasTex.needsUpdate = true;
  }

  // ---- Material ----
  const atlasTex = makeTexture(atlasCanvas);
  const nrm = fabricNormal().clone();
  nrm.needsUpdate = true;

  // Color is baked into the atlas — material.color stays white so it doesn't tint.
  const bodyMat = new THREE.MeshStandardMaterial({
    color: '#ffffff',
    map: atlasTex,
    normalMap: nrm,
    normalScale: new THREE.Vector2(0.45, 0.45),
    roughness: 0.82,
    metalness: 0.03,
    side: THREE.FrontSide,
  });

  const body = new THREE.Mesh(bodyGeom, bodyMat);
  body.castShadow = true;
  body.receiveShadow = true;

  const group = new THREE.Group();
  group.add(body);

  // Optional hood for hoodie
  if (spec.id === 'hoodie') {
    // Hood: a dome behind the collar
    const hoodShape = new THREE.Shape();
    hoodShape.moveTo(-0.38, 0);
    hoodShape.bezierCurveTo(-0.55, 0.65, 0.55, 0.65, 0.38, 0);
    hoodShape.lineTo(-0.38, 0);
    const hoodGeom = new THREE.ExtrudeGeometry(hoodShape, {
      depth: 0.5, bevelEnabled: true, bevelThickness: 0.06, bevelSize: 0.06, bevelSegments: 3, curveSegments: 20,
    });
    hoodGeom.center();
    dome(hoodGeom, 0.5);
    const hoodMat = new THREE.MeshStandardMaterial({
      color: currentBodyColor, normalMap: nrm, normalScale: new THREE.Vector2(0.4, 0.4),
      roughness: 0.82, metalness: 0.03,
    });
    const hood = new THREE.Mesh(hoodGeom, hoodMat);
    hood.position.set(0, geomBB.max.y - 0.1, -0.22);
    hood.castShadow = true;
    hood.receiveShadow = true;
    group.add(hood);
    group._hood = hood;

    // Drawstrings
    const stringMat = new THREE.MeshStandardMaterial({ color: '#efefef', roughness: 0.7 });
    const s1 = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.012, 0.5, 8), stringMat);
    s1.position.set(-0.08, geomBB.max.y - 0.35, BODY_DEPTH / 2 + 0.04);
    group.add(s1);
    const s2 = s1.clone();
    s2.position.x = 0.08;
    group.add(s2);
  }

  // Hanger above the garment
  const hanger = makeHanger();
  hanger.position.y = geomBB.max.y + 0.15;
  group.add(hanger);
  group._hanger = hanger;

  // ---- Public API ----
  function setBodyColor(hex) {
    currentBodyColor = hex;
    compositeAtlas();
    if (group._hood) group._hood.material.color.set(hex);
  }

  function setMaterial({ roughness, metalness }) {
    if (roughness != null) {
      bodyMat.roughness = roughness;
      if (group._hood) group._hood.material.roughness = roughness;
    }
    if (metalness != null) {
      bodyMat.metalness = metalness;
      if (group._hood) group._hood.material.metalness = metalness;
    }
  }

  function markFaceDirty(_face) {
    compositeAtlas();
  }

  function setHangerVisible(v) {
    group._hanger.visible = !!v;
  }

  compositeAtlas();

  return {
    kind: spec.id,
    name: spec.name,
    group,
    faces,
    printAreas: {
      front: { width_mm: 320, height_mm: 420 },
      back:  { width_mm: 320, height_mm: 420 },
      left:  { width_mm:  90, height_mm: 180 },
      right: { width_mm:  90, height_mm: 180 },
    },
    setBodyColor,
    setMaterial,
    markFaceDirty,
    setHangerVisible,
    TEX_SIZE: TEX_W,
  };
}
