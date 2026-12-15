# White Dragon Live2D Studio (白龙娘 Live2D Studio)

> 📖 **新手 / AI 协作用户请先看**：[用户操作手册（零基础保姆级指南）](./用户操作手册.md) · [12 组分层拆图提示词清单](./12组分层拆图提示词清单.md)

A zero-SDK WebGL2 Live2D character & interactive Studio built with React, TypeScript, Vite, Bézier FFD & Stencil masking, Physics3 coupled pendulums, and local privacy-first MediaPipe ARKit 52 face tracking.

## Features

- **Zero-SDK WebGL2 Renderer**: Custom mesh deformation, Bézier FFD, stencil masking, and layered compositing.
- **Physics3 Coupled Pendulums**: Real-time secondary motion for hair, sleeves, ribbon tassels, wings, and tail.
- **Local Privacy Face Tracking**: Runs MediaPipe Face Landmarker locally in the browser (ARKit 52 blendshapes).
- **Character Pack & Rig Pipeline**: Layered character artwork (`raw_nb3/`), rig build script (`scripts/build-white-dragon-rig.mjs`), and visual QA outputs (`qa_output/`).

## Quick Start

```bash
npm install
npm run dev
```

### Useful Scripts

- `npm run dev` — Start local Vite development server
- `npm run build` — Type-check and build production bundle
- `npm run rig:build` — Rebuild the White Dragon Live2D rig pack
- `npm run preview` — Preview production build locally
- `npm run deploy` — Deploy static assets via Wrangler

## License

Licensed under [AGPL-3.0-only](./LICENSE).
