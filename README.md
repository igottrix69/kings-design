# Kings Design

A personal, browser-based 3D apparel designer. Drop artwork onto 3D garments, tune color and fabric, and export production-ready print files, renders, and spec sheets. Everything runs locally in your browser — no account, no uploads.

## Features

- **3D garment preview** — t-shirt, hoodie, long sleeve, polo, and jersey with orbit/zoom/pan controls
- **Artwork placement** — PNG / JPG / SVG upload, drag to position, scale, rotate, tint, duplicate
- **Text layers** — add bold apparel text in any color
- **Multiple print faces** — front, back, left sleeve, right sleeve (independent artwork per face)
- **Halftone effect** — raster-to-dots pattern for screen print prep
- **Vectorize** — turn a raster image into a clean high-contrast silhouette (useful for DTF)
- **Material controls** — fabric roughness and sheen, three light rigs (studio / softbox / dramatic), custom backdrop
- **Print-file export** — 300 DPI PNG, sized exactly to each face's printable area in mm / cm / in
- **Spec sheet** — one-click SVG spec sheet with all four face previews and measurements
- **Studio render** — PNG screenshot of the current 3D view
- **360° turntable video** — WebM recording of the garment rotating

## Running locally

Any static file server works. The quickest option:

```bash
npx serve .
```

Then open `http://localhost:3000`.

## Deploying to Vercel

The repo deploys as-is — no build step. On Vercel, import the repository and leave the defaults (framework: "Other", build command: empty, output directory: `.`).

## Project layout

```
kings-design/
├── index.html           # Landing page
├── builder.html         # The 3D designer
├── assets/              # Logo + favicon (SVG)
├── css/styles.css       # Theme (black + navy)
├── js/builder/
│   ├── main.js          # Entry point, wires UI to scene
│   ├── scene.js         # Three.js scene, camera, lights, orbit
│   ├── garments.js      # Procedural garment geometry + textures
│   ├── artwork.js       # Layer system, halftone, vectorize
│   ├── export.js        # PNG / print file / spec sheet / video
│   └── ui.js            # DOM helpers, garment tiles, modal, toast
├── vercel.json          # Vercel static-site config
└── package.json         # Metadata, `npm start` convenience
```

## Dependencies

Three.js is loaded directly from a CDN via an `<script type="importmap">` tag — no build step, no `node_modules`. Pinning the exact version keeps renders reproducible.

## License

MIT. Personal use.
