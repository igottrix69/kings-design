// Photo-style mockup renderer.
//
// Pipeline (Option A):
//   1. Create ONE procedural grey-shirt template canvas with:
//        - RGB: light-grey body with painted shadows (darker) and highlights (brighter)
//        - Alpha: 1 inside silhouette, 0 outside
//   2. On render:
//        a. Draw template onto an offscreen
//        b. Multiply with chosen color → tinted shirt (full color at highlights,
//           darker tinted color at shadows)
//        c. destination-in template → restore silhouette alpha
//        d. Draw artwork clipped to the print-zone rect
//        e. Re-draw template with multiply at reduced alpha → artwork picks up
//           fabric shadows
//        f. destination-in template again → trim any overspill
//   3. Blit the offscreen onto the output canvas with a soft drop shadow.

// ---------- Procedural shirt template ----------

function tshirtSilhouette(w, h) {
  const p = new Path2D();
  const cx = w / 2;
  const topY = h * 0.185;
  const neckW = w * 0.07;
  const shoulderY = h * 0.22;
  const shoulderTipX = w * 0.30;
  const sleeveTipX = w * 0.42;
  const sleeveTipY = h * 0.48;
  const sleeveHemY = h * 0.60;
  const sleeveHemX = w * 0.345;
  const underarmY = h * 0.47;
  const waistX = w * 0.195;
  const hemY = h * 0.91;

  // left neck → clockwise
  p.moveTo(cx - neckW, topY);
  // left shoulder slope
  p.quadraticCurveTo(cx - shoulderTipX * 0.55, topY - h * 0.005, cx - shoulderTipX, shoulderY);
  // left sleeve outer curve to tip
  p.bezierCurveTo(
    cx - shoulderTipX - w * 0.04, shoulderY + h * 0.06,
    cx - sleeveTipX + w * 0.005, sleeveTipY - h * 0.03,
    cx - sleeveTipX, sleeveTipY
  );
  // left sleeve cuff
  p.lineTo(cx - sleeveHemX, sleeveHemY);
  // inside sleeve back to underarm
  p.bezierCurveTo(
    cx - shoulderTipX * 0.55, sleeveHemY + h * 0.015,
    cx - waistX - w * 0.015, underarmY + h * 0.035,
    cx - waistX, underarmY
  );
  // left body side (slight waist taper)
  p.bezierCurveTo(
    cx - waistX + w * 0.006, (underarmY + hemY) * 0.5,
    cx - waistX - w * 0.015, (underarmY + hemY) * 0.5 + h * 0.08,
    cx - waistX, hemY - h * 0.015
  );
  // left hem corner
  p.quadraticCurveTo(cx - waistX + w * 0.005, hemY, cx - waistX + w * 0.02, hemY);
  // bottom hem, gentle smile
  p.quadraticCurveTo(cx, hemY + h * 0.008, cx + waistX - w * 0.02, hemY);
  // right hem corner
  p.quadraticCurveTo(cx + waistX - w * 0.005, hemY, cx + waistX, hemY - h * 0.015);
  // right body side (mirror)
  p.bezierCurveTo(
    cx + waistX + w * 0.015, (underarmY + hemY) * 0.5 + h * 0.08,
    cx + waistX - w * 0.006, (underarmY + hemY) * 0.5,
    cx + waistX, underarmY
  );
  // right underarm to sleeve
  p.bezierCurveTo(
    cx + waistX + w * 0.015, underarmY + h * 0.035,
    cx + shoulderTipX * 0.55, sleeveHemY + h * 0.015,
    cx + sleeveHemX, sleeveHemY
  );
  // right cuff
  p.lineTo(cx + sleeveTipX, sleeveTipY);
  // right sleeve outer
  p.bezierCurveTo(
    cx + sleeveTipX - w * 0.005, sleeveTipY - h * 0.03,
    cx + shoulderTipX + w * 0.04, shoulderY + h * 0.06,
    cx + shoulderTipX, shoulderY
  );
  // right shoulder slope
  p.quadraticCurveTo(cx + shoulderTipX * 0.55, topY - h * 0.005, cx + neckW, topY);
  // neckline curve
  p.bezierCurveTo(
    cx + neckW * 0.55, topY + h * 0.028,
    cx - neckW * 0.55, topY + h * 0.028,
    cx - neckW, topY
  );
  p.closePath();

  return {
    path: p,
    dims: {
      cx, topY, shoulderY, shoulderTipX, sleeveTipX, sleeveTipY,
      sleeveHemX, sleeveHemY, underarmY, waistX, hemY, neckW,
    },
  };
}

function drawNoiseTile(size = 128, contrast = 70) {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const ctx = c.getContext('2d');
  const id = ctx.createImageData(size, size);
  for (let i = 0; i < id.data.length; i += 4) {
    const v = 128 + Math.floor((Math.random() - 0.5) * contrast);
    id.data[i] = v; id.data[i + 1] = v; id.data[i + 2] = v; id.data[i + 3] = 255;
  }
  ctx.putImageData(id, 0, 0);
  return c;
}

// Paints the greyscale shirt with baked shadows and highlights.
// Design target: body ≈ #e4e4e4; highlights up to #ffffff; shadows down to ~#333.
function paintShirtTemplate(ctx, w, h) {
  const { path, dims } = tshirtSilhouette(w, h);
  const cx = dims.cx;

  // Base body (light grey — color multiplied over this = near-full color)
  ctx.save();
  ctx.fillStyle = '#e4e4e4';
  ctx.fill(path);

  // Everything from here on is clipped to the shirt
  ctx.clip(path);

  // Chest soft highlight (upper-left biased, key light is upper-left)
  {
    const hx = cx - w * 0.06;
    const hy = h * 0.37;
    const g = ctx.createRadialGradient(hx, hy, 0, hx, hy, w * 0.32);
    g.addColorStop(0, 'rgba(255,255,255,0.45)');
    g.addColorStop(0.55, 'rgba(255,255,255,0.12)');
    g.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, w, h);
  }

  // Right-side wrap shadow (light comes from upper-left so right side is dark)
  {
    const g = ctx.createLinearGradient(w * 0.45, 0, w * 0.98, 0);
    g.addColorStop(0, 'rgba(0,0,0,0)');
    g.addColorStop(0.55, 'rgba(0,0,0,0.12)');
    g.addColorStop(1, 'rgba(0,0,0,0.42)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, w, h);
  }

  // Left edge soft shadow (subtle)
  {
    const g = ctx.createLinearGradient(0, 0, w * 0.18, 0);
    g.addColorStop(0, 'rgba(0,0,0,0.22)');
    g.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, w * 0.18, h);
  }

  // Hem bottom shadow
  {
    const y0 = h * 0.78, y1 = h;
    const g = ctx.createLinearGradient(0, y0, 0, y1);
    g.addColorStop(0, 'rgba(0,0,0,0)');
    g.addColorStop(1, 'rgba(0,0,0,0.32)');
    ctx.fillStyle = g;
    ctx.fillRect(0, y0, w, y1 - y0);
  }

  // Deep underarm pockets (both sides, right a bit deeper)
  for (const side of [-1, 1]) {
    const ax = cx + side * w * 0.21;
    const ay = h * 0.455;
    const r = w * 0.11;
    const g = ctx.createRadialGradient(ax, ay, 0, ax, ay, r);
    g.addColorStop(0, side > 0 ? 'rgba(0,0,0,0.72)' : 'rgba(0,0,0,0.5)');
    g.addColorStop(0.45, 'rgba(0,0,0,0.25)');
    g.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = g;
    ctx.fillRect(ax - r, ay - r, r * 2, r * 2);
  }

  // Collar ring shadow (and a bright rib highlight just below it)
  {
    const ccx = cx, ccy = h * 0.215;
    const inR = w * 0.022, outR = w * 0.085;
    const g = ctx.createRadialGradient(ccx, ccy, inR, ccx, ccy, outR);
    g.addColorStop(0, 'rgba(0,0,0,0.55)');
    g.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = g;
    ctx.fillRect(ccx - outR, ccy - outR, outR * 2, outR * 2);

    ctx.strokeStyle = 'rgba(255,255,255,0.3)';
    ctx.lineWidth = w * 0.004;
    ctx.beginPath();
    ctx.ellipse(ccx, h * 0.195, w * 0.055, h * 0.013, 0, Math.PI * 0.08, Math.PI * 0.92);
    ctx.stroke();
  }

  // Shoulder cap highlights (rim light along the top edge of both shoulders)
  for (const side of [-1, 1]) {
    const sx = cx + side * w * 0.20, sy = h * 0.235;
    const g = ctx.createRadialGradient(sx, sy, 0, sx, sy, w * 0.13);
    g.addColorStop(0, side < 0 ? 'rgba(255,255,255,0.4)' : 'rgba(255,255,255,0.18)');
    g.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = g;
    ctx.fillRect(sx - w * 0.13, sy - w * 0.13, w * 0.26, w * 0.26);
  }

  // Sleeve cuff shadows + highlight on the roll
  for (const side of [-1, 1]) {
    const scX = cx + side * w * 0.38, scY = h * 0.57;
    const r = w * 0.04;
    const g = ctx.createRadialGradient(scX, scY, 0, scX, scY, r);
    g.addColorStop(0, 'rgba(0,0,0,0.5)');
    g.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = g;
    ctx.fillRect(scX - r, scY - r, r * 2, r * 2);

    const hx = cx + side * w * 0.36, hy = h * 0.52;
    const g2 = ctx.createRadialGradient(hx, hy, 0, hx, hy, w * 0.04);
    g2.addColorStop(0, 'rgba(255,255,255,0.25)');
    g2.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = g2;
    ctx.fillRect(hx - w * 0.04, hy - w * 0.04, w * 0.08, w * 0.08);
  }

  // Diagonal armpit folds (soft curves from armpit sweeping toward chest)
  ctx.strokeStyle = 'rgba(0,0,0,0.14)';
  ctx.lineWidth = w * 0.0028;
  for (const side of [-1, 1]) {
    for (let i = 0; i < 4; i++) {
      const off = i * (w * 0.008);
      ctx.beginPath();
      ctx.moveTo(cx + side * w * 0.20, h * 0.46 + off);
      ctx.quadraticCurveTo(
        cx + side * w * 0.12, h * 0.55 + off * 1.3,
        cx + side * w * 0.04, h * 0.66 + off * 1.6
      );
      ctx.stroke();
    }
  }

  // Hem gather lines
  ctx.strokeStyle = 'rgba(0,0,0,0.09)';
  ctx.lineWidth = w * 0.0022;
  for (let i = 0; i < 5; i++) {
    const y = h * 0.84 + i * w * 0.007;
    ctx.beginPath();
    ctx.moveTo(cx - w * 0.17, y);
    ctx.bezierCurveTo(
      cx - w * 0.07, y - w * 0.004,
      cx + w * 0.07, y - w * 0.004,
      cx + w * 0.17, y
    );
    ctx.stroke();
  }

  // Vertical drape streaks
  ctx.strokeStyle = 'rgba(0,0,0,0.06)';
  ctx.lineWidth = w * 0.0035;
  for (const offX of [-0.14, 0.11, -0.04]) {
    ctx.beginPath();
    const yTop = h * 0.5, yBot = h * 0.86;
    ctx.moveTo(cx + w * offX, yTop);
    ctx.quadraticCurveTo(cx + w * (offX + 0.018), (yTop + yBot) / 2, cx + w * (offX - 0.012), yBot);
    ctx.stroke();
  }

  // Fabric grain (overlay blend)
  {
    const tile = drawNoiseTile(96, 50);
    const pat = ctx.createPattern(tile, 'repeat');
    ctx.save();
    ctx.globalCompositeOperation = 'overlay';
    ctx.globalAlpha = 0.09;
    ctx.fillStyle = pat;
    ctx.fillRect(0, 0, w, h);
    ctx.restore();
  }

  ctx.restore();
}

// ---------- Public API ----------

export function createShirtTemplate({ width = 1200, height = 1400 } = {}) {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';

  paintShirtTemplate(ctx, width, height);

  // Print zones (rectangles in canvas pixel coords where artwork is clipped)
  const printZones = {
    front: { x: width * 0.32, y: height * 0.28, w: width * 0.36, h: height * 0.44 },
    back:  { x: width * 0.30, y: height * 0.26, w: width * 0.40, h: height * 0.52 },
    left:  { x: width * 0.095, y: height * 0.44, w: width * 0.085, h: height * 0.14 },
    right: { x: width * 0.82,  y: height * 0.44, w: width * 0.085, h: height * 0.14 },
  };

  return { canvas, printZones, width, height };
}

/**
 * Render a photorealistic-style mockup into outCanvas.
 * @param {object} args
 * @param {HTMLCanvasElement} args.outCanvas
 * @param {object} args.template         - from createShirtTemplate
 * @param {string} args.color            - e.g. "#4a7c59"
 * @param {object} args.faceCanvases     - { front, back, left, right } (user-painted art, TEX_SIZE × TEX_SIZE)
 * @param {'front'|'back'} [args.view]   - which view to render (front default)
 * @param {string} [args.background]     - CSS color for the backdrop
 * @param {boolean} [args.showPrintZone] - draw a thin dashed rectangle over the active print zone
 */
export function renderMockup({
  outCanvas, template, color, faceCanvases,
  view = 'front', background = '#0a1628', showPrintZone = false,
}) {
  const outCtx = outCanvas.getContext('2d');
  const W = outCanvas.width, H = outCanvas.height;
  const tw = template.canvas.width, th = template.canvas.height;

  // Backdrop — soft radial for product-shot feel
  const bg = outCtx.createRadialGradient(W * 0.42, H * 0.38, 0, W * 0.5, H * 0.5, Math.max(W, H) * 0.7);
  bg.addColorStop(0, '#1b2a44');
  bg.addColorStop(1, background);
  outCtx.fillStyle = bg;
  outCtx.fillRect(0, 0, W, H);

  // Subtle backdrop vignette on the sides
  const vg = outCtx.createLinearGradient(0, 0, W, 0);
  vg.addColorStop(0, 'rgba(0,0,0,0.25)');
  vg.addColorStop(0.5, 'rgba(0,0,0,0)');
  vg.addColorStop(1, 'rgba(0,0,0,0.35)');
  outCtx.fillStyle = vg;
  outCtx.fillRect(0, 0, W, H);

  // Compose shirt into an offscreen so we can apply alpha mask + shadow
  const off = document.createElement('canvas');
  off.width = tw; off.height = th;
  const octx = off.getContext('2d');
  octx.imageSmoothingEnabled = true;
  octx.imageSmoothingQuality = 'high';

  // 1. Draw the grey template
  octx.drawImage(template.canvas, 0, 0);

  // 2. Multiply color over the whole template
  octx.globalCompositeOperation = 'multiply';
  octx.fillStyle = color;
  octx.fillRect(0, 0, tw, th);

  // 3. Restore silhouette mask
  octx.globalCompositeOperation = 'destination-in';
  octx.drawImage(template.canvas, 0, 0);
  octx.globalCompositeOperation = 'source-over';

  // 4. Artwork, clipped to its print zone
  //    For front view: front artwork in front PZ + both sleeve artworks in sleeve PZs
  //    For back view: back artwork in back PZ
  function drawArt(face) {
    const src = faceCanvases[face];
    const pz = template.printZones[face];
    if (!src || !pz) return;
    octx.save();
    octx.beginPath();
    octx.rect(pz.x, pz.y, pz.w, pz.h);
    octx.clip();
    octx.drawImage(src, pz.x, pz.y, pz.w, pz.h);
    octx.restore();
  }
  if (view === 'front') {
    drawArt('front'); drawArt('left'); drawArt('right');
  } else {
    drawArt('back');
  }

  // 5. Re-apply template (multiply, partial alpha) so the artwork area also
  //    picks up fabric shadows / highlights.
  octx.save();
  octx.globalCompositeOperation = 'multiply';
  octx.globalAlpha = 0.35;
  octx.drawImage(template.canvas, 0, 0);
  octx.restore();

  // 6. Trim overspill (destination-in silhouette)
  octx.globalCompositeOperation = 'destination-in';
  octx.drawImage(template.canvas, 0, 0);
  octx.globalCompositeOperation = 'source-over';

  // 7. Blit onto output with drop shadow for lift
  const scale = Math.min(W / tw, H / th) * 0.92;
  const dw = tw * scale, dh = th * scale;
  const dx = (W - dw) / 2;
  const dy = (H - dh) / 2;

  outCtx.save();
  outCtx.shadowColor = 'rgba(0,0,0,0.55)';
  outCtx.shadowBlur = 48;
  outCtx.shadowOffsetY = 22;
  outCtx.drawImage(off, dx, dy, dw, dh);
  outCtx.restore();

  // Optional printzone indicator
  if (showPrintZone) {
    const pz = template.printZones[view === 'back' ? 'back' : 'front'];
    outCtx.save();
    outCtx.setLineDash([8, 6]);
    outCtx.strokeStyle = 'rgba(110,168,255,0.55)';
    outCtx.lineWidth = 1.5;
    outCtx.strokeRect(dx + pz.x * scale, dy + pz.y * scale, pz.w * scale, pz.h * scale);
    outCtx.restore();
  }
}
