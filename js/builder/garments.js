import * as THREE from 'three';

const TEX_W = 2048;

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

// ─── Fabric normal map (jersey knit weave) ───
function makeFabricNormalMap(size = 512) {
  const data = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const i = (y * size + x) * 4;
      const knitU = Math.sin((x / size) * Math.PI * 80) * 0.12;
      const knitV = Math.sin((y / size) * Math.PI * 120) * 0.08;
      const crossKnit = Math.sin((x / size) * Math.PI * 40 + (y / size) * Math.PI * 40) * 0.06;
      const noise = (Math.random() - 0.5) * 0.15;
      const nx = knitU + crossKnit * 0.5 + noise * 0.3;
      const ny = knitV + crossKnit * 0.5 + noise * 0.3;
      data[i]     = Math.max(0, Math.min(255, 128 + nx * 127));
      data[i + 1] = Math.max(0, Math.min(255, 128 + ny * 127));
      data[i + 2] = 220;
      data[i + 3] = 255;
    }
  }
  const tex = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(14, 14);
  tex.needsUpdate = true;
  return tex;
}
let _fabricNrm = null;
function fabricNormal() {
  if (!_fabricNrm) _fabricNrm = makeFabricNormalMap(512);
  return _fabricNrm;
}

// ─── Wrinkle displacement normal map ───
function makeWrinkleNormalMap(size = 512) {
  const data = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const i = (y * size + x) * 4;
      const u = x / size, v = y / size;
      let nx = 0, ny = 0;
      // Diagonal fold lines from armpits
      nx += Math.sin((u * 3 + v * 5) * Math.PI * 2) * 0.08;
      ny += Math.sin((u * 5 - v * 3) * Math.PI * 2) * 0.06;
      // Vertical drape
      nx += Math.sin(u * Math.PI * 12) * 0.04 * Math.sin(v * Math.PI);
      // Horizontal gather near hem
      ny += Math.sin(u * Math.PI * 8) * 0.05 * Math.pow(v, 3);
      const noise = (Math.random() - 0.5) * 0.08;
      data[i]     = Math.max(0, Math.min(255, 128 + (nx + noise * 0.3) * 127));
      data[i + 1] = Math.max(0, Math.min(255, 128 + (ny + noise * 0.3) * 127));
      data[i + 2] = 230;
      data[i + 3] = 255;
    }
  }
  const tex = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(2, 2);
  tex.needsUpdate = true;
  return tex;
}

// ─── 3D tubular garment mesh builder ───
// Builds a shirt as cross-section rings lofted along Y axis, plus sleeve tubes.

function lerpV(a, b, t) { return a + (b - a) * t; }

function buildTubularBody(params) {
  const p = Object.assign({
    shoulderW: 0.52,
    chestW: 0.48,
    waistW: 0.44,
    hemW: 0.46,
    chestD: 0.22,
    waistD: 0.18,
    hemD: 0.17,
    shoulderD: 0.18,
    shoulderY: 1.25,
    chestY: 0.7,
    waistY: -0.1,
    hemY: -1.25,
    neckW: 0.12,
    neckD: 0.10,
    neckShape: 'crew',
    neckDropFront: 0.12,
    neckDropBack: 0.04,
    ringsPerSection: 6,
    segsAround: 32,
  }, params);

  const rings = [];
  const segA = p.segsAround;

  // Build ring cross-sections at key Y heights
  const sections = [
    { y: p.hemY,      wx: p.hemW,      wz: p.hemD,      taper: 0 },
    { y: p.waistY,    wx: p.waistW,    wz: p.waistD,    taper: 0 },
    { y: p.chestY,    wx: p.chestW,    wz: p.chestD,    taper: 0 },
    { y: p.shoulderY, wx: p.shoulderW, wz: p.shoulderD, taper: 0.15 },
  ];

  // Interpolate between sections
  for (let s = 0; s < sections.length - 1; s++) {
    const a = sections[s], b = sections[s + 1];
    const steps = p.ringsPerSection;
    for (let i = 0; i <= steps; i++) {
      if (s > 0 && i === 0) continue; // skip duplicate ring at join
      const t = i / steps;
      const smooth = t * t * (3 - 2 * t); // smoothstep
      const y  = lerpV(a.y, b.y, smooth);
      const wx = lerpV(a.wx, b.wx, smooth);
      const wz = lerpV(a.wz, b.wz, smooth);
      const taper = lerpV(a.taper, b.taper, smooth);
      rings.push({ y, wx, wz, taper });
    }
  }

  // Generate vertices, normals, UVs for body tube
  const positions = [];
  const normals = [];
  const uvs = [];
  const indices = [];

  const totalRings = rings.length;

  for (let r = 0; r < totalRings; r++) {
    const ring = rings[r];
    const v = r / (totalRings - 1); // 0 at hem, 1 at shoulder
    for (let s = 0; s <= segA; s++) {
      const angle = (s / segA) * Math.PI * 2;
      // Elliptical cross-section with shoulder taper
      let rx = ring.wx;
      let rz = ring.wz;
      // Shoulder taper: narrow at the top corners
      if (ring.taper > 0) {
        const sideAmount = Math.abs(Math.sin(angle));
        rx *= 1 - ring.taper * sideAmount * 0.3;
      }

      const x = Math.sin(angle) * rx;
      const z = Math.cos(angle) * rz;
      const y = ring.y;

      // Wrinkle displacement — subtle vertex noise for organic look
      const wrinkle = Math.sin(angle * 5 + y * 8) * 0.004 +
                      Math.sin(angle * 3 - y * 12) * 0.003;

      positions.push(x + wrinkle, y, z + wrinkle * 0.5);

      // Normal (outward from ellipse center)
      const nx = Math.sin(angle) / rx;
      const nz = Math.cos(angle) / rz;
      const nLen = Math.sqrt(nx * nx + nz * nz);
      normals.push(nx / nLen, 0, nz / nLen);

      // UV: front half U=0..0.5, back half U=0.5..1
      // angle=0 is front center, PI is back center
      const u = s / segA;
      uvs.push(u, v);
    }
  }

  // Triangulate the tube
  for (let r = 0; r < totalRings - 1; r++) {
    for (let s = 0; s < segA; s++) {
      const a = r * (segA + 1) + s;
      const b = a + 1;
      const c = (r + 1) * (segA + 1) + s;
      const d = c + 1;
      indices.push(a, c, b);
      indices.push(b, c, d);
    }
  }

  // Cut the neckline — push top ring vertices down where neck opening is
  const topRingStart = (totalRings - 1) * (segA + 1);
  for (let s = 0; s <= segA; s++) {
    const angle = (s / segA) * Math.PI * 2;
    const idx = (topRingStart + s) * 3;
    // Front of neck: angle near 0 (and 2PI)
    // Back of neck: angle near PI
    const isFront = Math.cos(angle) > 0;
    const neckAngle = Math.abs(Math.sin(angle)); // 0 at front/back center, 1 at sides
    const neckRadius = p.neckW / p.shoulderW;

    if (neckAngle < neckRadius * 1.5) {
      // Inside neck opening — drop these vertices
      const dropAmount = isFront ? p.neckDropFront : p.neckDropBack;
      const neckBlend = Math.max(0, 1 - neckAngle / (neckRadius * 1.5));
      const smoothDrop = neckBlend * neckBlend * (3 - 2 * neckBlend);
      positions[idx + 1] -= smoothDrop * dropAmount;
      // Also pull inward slightly for collar recess
      positions[idx] *= 1 - smoothDrop * 0.15;
      positions[idx + 2] *= 1 - smoothDrop * 0.1;
    }
  }

  const geom = new THREE.BufferGeometry();
  geom.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geom.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  geom.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geom.setIndex(indices);
  geom.computeVertexNormals();

  return { geometry: geom, rings, params: p };
}

// Build a sleeve as a tapered tube
function buildSleeveTube(params) {
  const p = Object.assign({
    shoulderPos: [0.52, 1.15, 0],
    angle: 0.4,         // radians down from horizontal
    length: 0.65,
    radiusStart: 0.14,
    radiusEnd: 0.11,
    segments: 8,
    segsAround: 16,
  }, params);

  const positions = [], normals = [], uvs = [], indices = [];
  const dir = new THREE.Vector3(
    Math.sign(p.shoulderPos[0]) * Math.cos(p.angle),
    -Math.sin(p.angle),
    0
  ).normalize();

  const up = new THREE.Vector3(0, 1, 0);
  const right = new THREE.Vector3().crossVectors(dir, up).normalize();
  const forward = new THREE.Vector3().crossVectors(right, dir).normalize();

  for (let i = 0; i <= p.segments; i++) {
    const t = i / p.segments;
    const radius = lerpV(p.radiusStart, p.radiusEnd, t);
    const center = new THREE.Vector3(
      p.shoulderPos[0] + dir.x * t * p.length,
      p.shoulderPos[1] + dir.y * t * p.length,
      p.shoulderPos[2] + dir.z * t * p.length
    );

    for (let s = 0; s <= p.segsAround; s++) {
      const angle = (s / p.segsAround) * Math.PI * 2;
      const x = center.x + (right.x * Math.cos(angle) + forward.x * Math.sin(angle)) * radius;
      const y = center.y + (right.y * Math.cos(angle) + forward.y * Math.sin(angle)) * radius;
      const z = center.z + (right.z * Math.cos(angle) + forward.z * Math.sin(angle)) * radius;

      const wrk = Math.sin(angle * 4 + t * 10) * 0.003;
      positions.push(x + wrk, y, z + wrk);

      const nx = right.x * Math.cos(angle) + forward.x * Math.sin(angle);
      const ny = right.y * Math.cos(angle) + forward.y * Math.sin(angle);
      const nz = right.z * Math.cos(angle) + forward.z * Math.sin(angle);
      normals.push(nx, ny, nz);

      uvs.push(s / p.segsAround, t);
    }
  }

  const segA = p.segsAround;
  for (let i = 0; i < p.segments; i++) {
    for (let s = 0; s < segA; s++) {
      const a = i * (segA + 1) + s;
      const b = a + 1;
      const c = (i + 1) * (segA + 1) + s;
      const d = c + 1;
      indices.push(a, c, b);
      indices.push(b, c, d);
    }
  }

  const geom = new THREE.BufferGeometry();
  geom.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geom.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  geom.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geom.setIndex(indices);
  geom.computeVertexNormals();
  return geom;
}

// Build collar ring
function buildCollarRing(neckW, neckD, shoulderY, neckDropFront, thickness = 0.025) {
  const curve = new THREE.CurvePath();
  const pts = [];
  const segs = 32;
  for (let i = 0; i <= segs; i++) {
    const angle = (i / segs) * Math.PI * 2;
    const isFront = Math.cos(angle) > 0;
    const drop = isFront ? neckDropFront * 0.7 : neckDropFront * 0.2;
    const neckBlend = Math.max(0, 1 - Math.abs(Math.sin(angle)) * 1.5);
    const y = shoulderY - neckBlend * drop;
    pts.push(new THREE.Vector3(
      Math.sin(angle) * neckW * 1.05,
      y,
      Math.cos(angle) * neckD * 1.05
    ));
  }
  const path = new THREE.CatmullRomCurve3(pts, true);
  const geom = new THREE.TubeGeometry(path, 32, thickness, 8, true);
  return geom;
}

// ─── Hanger ───
function makeHanger() {
  const g = new THREE.Group();
  const mat = new THREE.MeshStandardMaterial({ color: '#d0d5df', metalness: 0.85, roughness: 0.25 });

  // Triangular hanger shape
  const pts = [];
  const hw = 0.65, hh = 0.25;
  pts.push(new THREE.Vector3(-hw, 0, 0));
  pts.push(new THREE.Vector3(-hw * 0.3, hh * 0.8, 0));
  pts.push(new THREE.Vector3(0, hh, 0));
  pts.push(new THREE.Vector3(hw * 0.3, hh * 0.8, 0));
  pts.push(new THREE.Vector3(hw, 0, 0));
  const hangerCurve = new THREE.CatmullRomCurve3(pts, false);
  const hangerGeom = new THREE.TubeGeometry(hangerCurve, 20, 0.02, 8, false);
  const hangerMesh = new THREE.Mesh(hangerGeom, mat);
  g.add(hangerMesh);

  // Hook
  const hookPts = [];
  for (let i = 0; i <= 16; i++) {
    const t = (i / 16) * Math.PI * 1.2 - Math.PI * 0.1;
    hookPts.push(new THREE.Vector3(Math.sin(t) * 0.07, hh + 0.08 + Math.cos(t) * 0.07 + (i / 16) * 0.12, 0));
  }
  const hookCurve = new THREE.CatmullRomCurve3(hookPts);
  const hookGeom = new THREE.TubeGeometry(hookCurve, 16, 0.015, 8, false);
  g.add(new THREE.Mesh(hookGeom, mat));

  g.traverse(o => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
  return g;
}

// ─── Baked shading painted into the atlas ───
function paintBodyShading(ctx, w, h, { isBack = false } = {}) {
  // Chest/upper highlight
  {
    const cx = isBack ? w * 0.5 : w * 0.38;
    const cy = h * 0.25;
    const g = ctx.createRadialGradient(cx, cy, 0, cx, cy, w * 0.45);
    g.addColorStop(0, isBack ? 'rgba(255,255,255,0.08)' : 'rgba(255,255,255,0.18)');
    g.addColorStop(0.5, 'rgba(255,255,255,0.06)');
    g.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, w, h);
  }
  // Side shadows
  {
    const g = ctx.createLinearGradient(0, 0, w, 0);
    g.addColorStop(0, 'rgba(0,0,0,0.12)');
    g.addColorStop(0.15, 'rgba(0,0,0,0.03)');
    g.addColorStop(0.5, 'rgba(0,0,0,0)');
    g.addColorStop(0.85, 'rgba(0,0,0,0.03)');
    g.addColorStop(1, 'rgba(0,0,0,0.12)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, w, h);
  }
  // Hem darkening
  {
    const g = ctx.createLinearGradient(0, h * 0.8, 0, h);
    g.addColorStop(0, 'rgba(0,0,0,0)');
    g.addColorStop(1, 'rgba(0,0,0,0.15)');
    ctx.fillStyle = g;
    ctx.fillRect(0, h * 0.8, w, h * 0.2);
  }
  // Underarm shadows
  {
    for (const side of [0.12, 0.88]) {
      const cx = w * side, cy = h * 0.18;
      const g = ctx.createRadialGradient(cx, cy, 0, cx, cy, w * 0.12);
      g.addColorStop(0, 'rgba(0,0,0,0.25)');
      g.addColorStop(0.6, 'rgba(0,0,0,0.08)');
      g.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = g;
      ctx.fillRect(cx - w * 0.12, cy - w * 0.12, w * 0.24, w * 0.24);
    }
  }
  // Collar shadow
  {
    const g = ctx.createLinearGradient(0, 0, 0, h * 0.06);
    g.addColorStop(0, 'rgba(0,0,0,0.20)');
    g.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = g;
    ctx.fillRect(w * 0.3, 0, w * 0.4, h * 0.06);
  }
}

function paintWrinkleLines(ctx, w, h) {
  ctx.strokeStyle = 'rgba(0,0,0,0.06)';
  ctx.lineWidth = Math.max(1.5, w * 0.002);
  // Diagonal folds from underarm
  for (const xStart of [0.15, 0.85]) {
    for (let i = 0; i < 3; i++) {
      ctx.beginPath();
      ctx.moveTo(w * xStart, h * (0.15 + i * 0.03));
      ctx.quadraticCurveTo(w * 0.5, h * (0.3 + i * 0.03), w * (1 - xStart), h * (0.4 + i * 0.02));
      ctx.stroke();
    }
  }
  // Vertical drape lines
  ctx.strokeStyle = 'rgba(0,0,0,0.04)';
  for (const x of [0.35, 0.65]) {
    ctx.beginPath();
    ctx.moveTo(w * x, h * 0.2);
    ctx.quadraticCurveTo(w * (x + 0.02), h * 0.5, w * (x - 0.01), h * 0.85);
    ctx.stroke();
  }
  // Hem gather
  ctx.strokeStyle = 'rgba(0,0,0,0.05)';
  for (let i = 0; i < 3; i++) {
    ctx.beginPath();
    ctx.moveTo(w * 0.15, h * (0.92 + i * 0.015));
    ctx.bezierCurveTo(w * 0.35, h * (0.91 + i * 0.015), w * 0.65, h * (0.91 + i * 0.015), w * 0.85, h * (0.92 + i * 0.015));
    ctx.stroke();
  }
}

function paintGrain(ctx, w, h, strength = 0.04) {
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
  ctx.save();
  ctx.globalAlpha = strength;
  ctx.globalCompositeOperation = 'overlay';
  ctx.fillStyle = ctx.createPattern(n, 'repeat');
  ctx.fillRect(0, 0, w, h);
  ctx.restore();
}

// ─── Garment type configs ───
const BODY_PARAMS = {
  tshirt: {},
  hoodie: { shoulderW: 0.56, chestW: 0.52, waistW: 0.50, hemW: 0.52, chestD: 0.26, waistD: 0.22, hemY: -1.35 },
  longsleeve: {},
  polo: { neckShape: 'polo', neckDropFront: 0.08 },
  jersey: { shoulderW: 0.56, chestW: 0.52, waistW: 0.48, neckShape: 'v', neckDropFront: 0.20 },
  tanktop: { shoulderW: 0.38, neckDropFront: 0.18 },
  crewneck: { shoulderW: 0.56, chestW: 0.52, waistW: 0.52, hemW: 0.54, chestD: 0.26 },
  vneck: { neckShape: 'v', neckDropFront: 0.18 },
};

const SLEEVE_PARAMS = {
  tshirt:     { length: 0.55, angle: 0.45 },
  hoodie:     { length: 0.65, angle: 0.40, radiusStart: 0.16, radiusEnd: 0.12 },
  longsleeve: { length: 1.30, angle: 0.30, radiusEnd: 0.08, segments: 14 },
  polo:       { length: 0.55, angle: 0.45 },
  jersey:     { length: 0.55, angle: 0.42, radiusStart: 0.15 },
  tanktop:    null,
  crewneck:   { length: 0.60, angle: 0.42, radiusStart: 0.16, radiusEnd: 0.13 },
  vneck:      { length: 0.55, angle: 0.45 },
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

// ─── Main build function ───
export function buildGarment(kind) {
  const spec = GARMENT_KINDS.find(g => g.id === kind) || GARMENT_KINDS[0];
  const bodyP = BODY_PARAMS[spec.id] || {};
  const sleeveP = SLEEVE_PARAMS[spec.id];

  // Build 3D geometry
  const { geometry: bodyGeom, params: bp } = buildTubularBody(bodyP);

  const group = new THREE.Group();

  // ── Canvases ──
  const atlasW = TEX_W * 2, atlasH = TEX_W;
  const atlasCanvas = makeCanvas(atlasW, atlasH);
  const frontCanvas = makeCanvas(TEX_W, TEX_W);
  const backCanvas  = makeCanvas(TEX_W, TEX_W);
  const leftCanvas  = makeCanvas(TEX_W, TEX_W);
  const rightCanvas = makeCanvas(TEX_W, TEX_W);

  const faces = {
    front: { canvas: frontCanvas, label: 'Front' },
    back:  { canvas: backCanvas,  label: 'Back' },
    left:  { canvas: leftCanvas,  label: 'Left sleeve' },
    right: { canvas: rightCanvas, label: 'Right sleeve' },
  };

  let currentBodyColor = '#1a1a1a';

  // ── Atlas compositing ──
  const atlasTex = makeTexture(atlasCanvas);
  const nrmFabric = fabricNormal().clone();
  nrmFabric.needsUpdate = true;

  function compositeAtlas() {
    const ctx = atlasCanvas.getContext('2d');
    ctx.clearRect(0, 0, atlasW, atlasH);
    const halfW = atlasW / 2;

    // Front half
    ctx.fillStyle = currentBodyColor;
    ctx.fillRect(0, 0, halfW, atlasH);
    paintBodyShading(ctx, halfW, atlasH, { isBack: false });
    paintWrinkleLines(ctx, halfW, atlasH);
    paintGrain(ctx, halfW, atlasH, 0.04);
    ctx.drawImage(frontCanvas, 0, 0, halfW, atlasH);

    // Sleeve overlays on front half
    if (sleeveP) {
      const slW = halfW * 0.18, slH = atlasH * 0.25;
      ctx.drawImage(leftCanvas,  0, atlasH * 0.05, slW, slH);
      ctx.drawImage(rightCanvas, halfW - slW, atlasH * 0.05, slW, slH);
    }

    // Back half
    ctx.save();
    ctx.translate(halfW, 0);
    ctx.fillStyle = currentBodyColor;
    ctx.fillRect(0, 0, halfW, atlasH);
    paintBodyShading(ctx, halfW, atlasH, { isBack: true });
    paintWrinkleLines(ctx, halfW, atlasH);
    paintGrain(ctx, halfW, atlasH, 0.04);
    ctx.drawImage(backCanvas, 0, 0, halfW, atlasH);
    ctx.restore();

    atlasTex.needsUpdate = true;
  }

  // ── Material — soft matte cotton ──
  const bodyMat = new THREE.MeshStandardMaterial({
    color: '#ffffff',
    map: atlasTex,
    normalMap: nrmFabric,
    normalScale: new THREE.Vector2(0.35, 0.35),
    roughness: 0.92,
    metalness: 0.0,
    side: THREE.DoubleSide,
    envMapIntensity: 0.3,
  });

  const bodyMesh = new THREE.Mesh(bodyGeom, bodyMat);
  bodyMesh.castShadow = true;
  bodyMesh.receiveShadow = true;
  group.add(bodyMesh);

  // ── Sleeves ──
  if (sleeveP) {
    const sW = bp.shoulderW;
    const sY = bp.shoulderY - 0.08;
    for (const side of [-1, 1]) {
      const sleeveGeom = buildSleeveTube({
        shoulderPos: [side * sW, sY, 0],
        angle: sleeveP.angle || 0.45,
        length: sleeveP.length || 0.55,
        radiusStart: sleeveP.radiusStart || 0.14,
        radiusEnd: sleeveP.radiusEnd || 0.11,
        segments: sleeveP.segments || 8,
        segsAround: 16,
      });
      const sleeveMesh = new THREE.Mesh(sleeveGeom, bodyMat);
      sleeveMesh.castShadow = true;
      sleeveMesh.receiveShadow = true;
      group.add(sleeveMesh);
    }
  }

  // ── Collar ring ──
  const collarGeom = buildCollarRing(bp.neckW, bp.neckD || 0.10, bp.shoulderY, bp.neckDropFront || 0.12, 0.022);
  const collarMat = new THREE.MeshStandardMaterial({
    color: currentBodyColor,
    roughness: 0.88,
    metalness: 0.0,
    normalMap: nrmFabric,
    normalScale: new THREE.Vector2(0.3, 0.3),
  });
  const collarMesh = new THREE.Mesh(collarGeom, collarMat);
  collarMesh.castShadow = true;
  group.add(collarMesh);
  group._collar = collarMesh;

  // ── Hood for hoodie ──
  if (spec.id === 'hoodie') {
    const hoodPts = [];
    for (let i = 0; i <= 20; i++) {
      const t = i / 20;
      const angle = t * Math.PI;
      hoodPts.push(new THREE.Vector3(
        Math.sin(angle) * 0.22,
        bp.shoulderY + t * 0.5 - 0.05,
        -0.12 - Math.sin(angle) * 0.18
      ));
    }
    const hoodCurve = new THREE.CatmullRomCurve3(hoodPts);
    const hoodGeom = new THREE.TubeGeometry(hoodCurve, 16, 0.18, 12, false);
    const hoodMat = new THREE.MeshStandardMaterial({
      color: currentBodyColor, roughness: 0.9, metalness: 0.0,
      normalMap: nrmFabric, normalScale: new THREE.Vector2(0.3, 0.3),
    });
    const hoodMesh = new THREE.Mesh(hoodGeom, hoodMat);
    hoodMesh.castShadow = true;
    group.add(hoodMesh);
    group._hood = hoodMesh;

    // Drawstrings
    const dsMat = new THREE.MeshStandardMaterial({ color: '#eeeeee', roughness: 0.7 });
    for (const side of [-1, 1]) {
      const ds = new THREE.Mesh(new THREE.CylinderGeometry(0.008, 0.008, 0.45, 6), dsMat);
      ds.position.set(side * 0.06, bp.shoulderY - 0.25, bp.chestD + 0.03);
      group.add(ds);
    }
  }

  // ── Hanger ──
  const hanger = makeHanger();
  hanger.position.y = bp.shoulderY + 0.08;
  group.add(hanger);
  group._hanger = hanger;

  // ── Public API ──
  function setBodyColor(hex) {
    currentBodyColor = hex;
    collarMat.color.set(hex);
    if (group._hood) group._hood.material.color.set(hex);
    compositeAtlas();
  }

  function setMaterial({ roughness, metalness }) {
    if (roughness != null) bodyMat.roughness = roughness;
    if (metalness != null) bodyMat.metalness = metalness;
  }

  function markFaceDirty() {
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
    printAreas: getScaledPrintAreas(kind, 'M'),
    setBodyColor,
    setMaterial,
    markFaceDirty,
    setHangerVisible,
    TEX_SIZE: TEX_W,
  };
}
