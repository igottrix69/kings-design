import * as THREE from 'three';

// Each garment has 4 print faces: front, back, left (sleeve), right (sleeve).
// Each face has its own offscreen canvas used as a texture.
// Body mesh uses one texture (front-left half, back-right half).
// Each sleeve mesh uses its own texture.

const TEX_SIZE = 2048;   // texture resolution per face
const BODY_W = 2.0, BODY_H = 2.4;   // body panel size in 3D units
const BODY_DEPTH = 0.12;

function makeCanvas(w, h) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  const ctx = c.getContext('2d');
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  return c;
}

function fillCanvas(canvas, color) {
  const ctx = canvas.getContext('2d');
  ctx.save();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.fillStyle = color;
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.restore();
}

function makeTexture(canvas) {
  const t = new THREE.CanvasTexture(canvas);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  t.needsUpdate = true;
  return t;
}

// ------- Garment silhouette builders -------

function tshirtShape({ shoulder = 1.1, waist = 0.9, torsoH = 1.2, neck = 0.22, sleeveDrop = 0.18 } = {}) {
  const s = new THREE.Shape();
  // Start at neck-left-top, go clockwise viewed from front.
  s.moveTo(-neck, torsoH);
  s.lineTo(-shoulder + 0.05, torsoH - 0.02);
  s.lineTo(-shoulder, torsoH - sleeveDrop);
  s.lineTo(-shoulder + 0.10, torsoH - sleeveDrop - 0.12);
  s.lineTo(-waist - 0.05, 0 - torsoH + 0.1);
  s.lineTo(-waist, -torsoH);
  s.lineTo(waist, -torsoH);
  s.lineTo(waist + 0.05, -torsoH + 0.1);
  s.lineTo(shoulder - 0.10, torsoH - sleeveDrop - 0.12);
  s.lineTo(shoulder, torsoH - sleeveDrop);
  s.lineTo(shoulder - 0.05, torsoH - 0.02);
  s.lineTo(neck, torsoH);
  // Neck curve
  s.bezierCurveTo(neck, torsoH - 0.12, -neck, torsoH - 0.12, -neck, torsoH);
  return s;
}

function hoodieShape() {
  return tshirtShape({ shoulder: 1.18, waist: 0.98, torsoH: 1.22, neck: 0.26, sleeveDrop: 0.22 });
}

function longSleeveShape() {
  return tshirtShape({ shoulder: 1.0, waist: 0.88, torsoH: 1.2, neck: 0.22, sleeveDrop: 0.14 });
}

function poloShape() {
  return tshirtShape({ shoulder: 1.05, waist: 0.9, torsoH: 1.18, neck: 0.18, sleeveDrop: 0.16 });
}

function jerseyShape() {
  return tshirtShape({ shoulder: 1.15, waist: 1.05, torsoH: 1.25, neck: 0.22, sleeveDrop: 0.20 });
}

// Remap UVs so the FRONT face of an ExtrudeGeometry maps to texture U:[0, 0.5], V:[0, 1]
// and the BACK face maps mirrored to U:[0.5, 1.0], V:[0, 1].
// Sides are tucked to a tiny corner.
function remapExtrudeUVs(geom, depth) {
  geom.computeBoundingBox();
  const bb = geom.boundingBox;
  const sx = bb.max.x - bb.min.x, sy = bb.max.y - bb.min.y;
  const pos = geom.attributes.position;
  const uv = geom.attributes.uv;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
    const u = (x - bb.min.x) / sx;    // 0..1
    const v = (y - bb.min.y) / sy;    // 0..1
    if (z >= depth - 0.002) {
      uv.setXY(i, u * 0.5, v);                // front → left half
    } else if (z <= 0.002) {
      uv.setXY(i, 1 - u * 0.5, v);            // back  → right half, mirrored
    } else {
      uv.setXY(i, 0.998, 0.998);              // side  → corner pixel
    }
  }
  uv.needsUpdate = true;
}

// Sleeve geometry: an ExtrudeGeometry from a rounded trapezoid, UV mapped to full canvas.
function makeSleeve(long = false) {
  const h = long ? 1.6 : 0.65;
  const w1 = 0.42, w2 = long ? 0.3 : 0.38;
  const s = new THREE.Shape();
  s.moveTo(-w1, h/2);
  s.lineTo(w1, h/2);
  s.lineTo(w2, -h/2);
  s.lineTo(-w2, -h/2);
  s.lineTo(-w1, h/2);
  const g = new THREE.ExtrudeGeometry(s, { depth: BODY_DEPTH * 0.9, bevelEnabled: false });
  // UV remap: front half of sleeve → full canvas (artwork shows on outside of arm)
  g.computeBoundingBox();
  const bb = g.boundingBox;
  const sx = bb.max.x - bb.min.x, sy = bb.max.y - bb.min.y;
  const pos = g.attributes.position;
  const uv = g.attributes.uv;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
    const u = (x - bb.min.x) / sx;
    const v = (y - bb.min.y) / sy;
    if (z >= BODY_DEPTH * 0.9 - 0.002) {
      uv.setXY(i, u, v);  // outer face takes full texture
    } else {
      uv.setXY(i, 0.999, 0.999);
    }
  }
  uv.needsUpdate = true;
  return g;
}

const SHAPES = {
  tshirt:     tshirtShape,
  hoodie:     hoodieShape,
  longsleeve: longSleeveShape,
  polo:       poloShape,
  jersey:     jerseyShape,
};

export const GARMENT_KINDS = [
  { id: 'tshirt',     name: 'T-shirt',     long: false },
  { id: 'hoodie',     name: 'Hoodie',      long: false, hood: true },
  { id: 'longsleeve', name: 'Long sleeve', long: true },
  { id: 'polo',       name: 'Polo',        long: false },
  { id: 'jersey',     name: 'Jersey',      long: false },
];

export function buildGarment(kind) {
  const spec = GARMENT_KINDS.find(g => g.id === kind) || GARMENT_KINDS[0];
  const shape = SHAPES[spec.id]();

  // ------- Canvases (one per face) -------
  const bodyCanvas  = makeCanvas(TEX_SIZE * 2, TEX_SIZE);  // left=front, right=back
  const leftCanvas  = makeCanvas(TEX_SIZE, TEX_SIZE);
  const rightCanvas = makeCanvas(TEX_SIZE, TEX_SIZE);

  // Face-local canvases (what the user actually paints into)
  const frontCanvas = makeCanvas(TEX_SIZE, TEX_SIZE);
  const backCanvas  = makeCanvas(TEX_SIZE, TEX_SIZE);

  const faces = {
    front: { canvas: frontCanvas, label: 'Front' },
    back:  { canvas: backCanvas,  label: 'Back' },
    left:  { canvas: leftCanvas,  label: 'Left sleeve' },
    right: { canvas: rightCanvas, label: 'Right sleeve' },
  };

  function compositeBody() {
    const ctx = bodyCanvas.getContext('2d');
    ctx.clearRect(0, 0, bodyCanvas.width, bodyCanvas.height);
    ctx.drawImage(frontCanvas, 0, 0);
    ctx.drawImage(backCanvas, TEX_SIZE, 0);
    bodyTex.needsUpdate = true;
  }

  // ------- Body mesh -------
  const bodyGeom = new THREE.ExtrudeGeometry(shape, { depth: BODY_DEPTH, bevelEnabled: false });
  remapExtrudeUVs(bodyGeom, BODY_DEPTH);
  bodyGeom.center();
  bodyGeom.computeVertexNormals();

  const bodyTex = makeTexture(bodyCanvas);
  const bodyMat = new THREE.MeshStandardMaterial({
    color: '#1a1a1a',
    map: bodyTex,
    roughness: 0.72,
    metalness: 0.05,
    side: THREE.FrontSide,
  });
  const body = new THREE.Mesh(bodyGeom, bodyMat);
  body.castShadow = true;
  body.receiveShadow = true;

  // ------- Sleeves -------
  const leftTex = makeTexture(leftCanvas);
  const rightTex = makeTexture(rightCanvas);
  const sleeveMatL = bodyMat.clone(); sleeveMatL.map = leftTex;
  const sleeveMatR = bodyMat.clone(); sleeveMatR.map = rightTex;

  const sleeveGeom = makeSleeve(spec.long);
  sleeveGeom.center();

  const sleeveL = new THREE.Mesh(sleeveGeom, sleeveMatL);
  const sleeveR = new THREE.Mesh(sleeveGeom.clone(), sleeveMatR);

  // Position sleeves at shoulders. Body is centered.
  bodyGeom.computeBoundingBox();
  const bbb = bodyGeom.boundingBox;
  const topY = bbb.max.y - 0.3;
  const sideX = bbb.max.x - 0.05;

  sleeveL.position.set(-sideX - (spec.long ? 0.1 : 0.22), topY - (spec.long ? 0.3 : 0.1), 0);
  sleeveL.rotation.z = spec.long ? 0.3 : 0.9;
  sleeveR.position.set(sideX + (spec.long ? 0.1 : 0.22), topY - (spec.long ? 0.3 : 0.1), 0);
  sleeveR.rotation.z = -(spec.long ? 0.3 : 0.9);

  const group = new THREE.Group();
  group.add(body);
  group.add(sleeveL);
  group.add(sleeveR);

  // Hood for hoodie
  if (spec.hood) {
    const hoodShape = new THREE.Shape();
    hoodShape.moveTo(-0.32, 0);
    hoodShape.bezierCurveTo(-0.5, 0.45, 0.5, 0.45, 0.32, 0);
    hoodShape.lineTo(-0.32, 0);
    const hoodGeom = new THREE.ExtrudeGeometry(hoodShape, { depth: 0.35, bevelEnabled: true, bevelThickness: 0.04, bevelSize: 0.04, bevelSegments: 2 });
    hoodGeom.center();
    const hoodMat = bodyMat.clone(); hoodMat.map = null;
    const hood = new THREE.Mesh(hoodGeom, hoodMat);
    hood.position.set(0, bbb.max.y - 0.15, -0.1);
    hood.castShadow = true;
    group.add(hood);
    group._hood = hood;
  }

  // Set initial print-face sizes in mm (defaults)
  const defaultPrintArea = { width_mm: 320, height_mm: 420 };
  const defaultSleeveArea = { width_mm: 90, height_mm: 220 };
  const printAreas = {
    front: { ...defaultPrintArea },
    back:  { ...defaultPrintArea },
    left:  { ...defaultSleeveArea },
    right: { ...defaultSleeveArea },
  };

  function setBodyColor(hex) {
    bodyMat.color.set(hex);
    sleeveMatL.color.set(hex);
    sleeveMatR.color.set(hex);
    if (group._hood) group._hood.material.color.set(hex);
  }

  function setMaterial({ roughness, metalness }) {
    for (const m of [bodyMat, sleeveMatL, sleeveMatR]) {
      if (roughness != null) m.roughness = roughness;
      if (metalness != null) m.metalness = metalness;
    }
    if (group._hood) {
      if (roughness != null) group._hood.material.roughness = roughness;
      if (metalness != null) group._hood.material.metalness = metalness;
    }
  }

  function markFaceDirty(face) {
    if (face === 'front' || face === 'back') { compositeBody(); }
    else if (face === 'left')  { leftTex.needsUpdate = true; }
    else if (face === 'right') { rightTex.needsUpdate = true; }
  }

  // First composite
  compositeBody();

  return {
    kind: spec.id,
    name: spec.name,
    group,
    faces,
    printAreas,
    setBodyColor,
    setMaterial,
    markFaceDirty,
    TEX_SIZE,
  };
}
