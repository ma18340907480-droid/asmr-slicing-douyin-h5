# ASMR Slicing · H5 Prototype v0.5

A mobile-first 3D slicing prototype built with Three.js and Vite. The project is an independent implementation and does not include original game assets.

## Run locally

```bash
npm install
npm run dev
```

Create a production web build:

```bash
npm run build
npm run preview
```

Run regression checks:

```bash
npm test
```

## v0.5 changes

- Added combo streak and score feedback; rapid successful cuts increase the multiplier.
- Replaced fragment sphere-vs-sphere contacts with oriented bounding-box (OBB) separating-axis tests (SAT), reducing false collisions between thin or rotated fragments.
- Floor contact now uses the fragment's rotated OBB support extent instead of a spherical radius.
- Settled fragments remain static unless contacted by a moving fragment; collision impulses are mass-weighted using OBB volume estimates.
- Swipe audio now runs continuously during pointer movement, with gain and filter frequency modulated by swipe speed and material; it fades out on release/cancel. A short cut transient remains as impact feedback.
- Jelly fragments receive a short squash-and-rebound deformation after each cut.
- Added GitHub Actions checks for the Node regression suite and Vite production build.

## v0.2 baseline changes

- A successful cut replaces the selected mesh with two real mesh halves.
- Both halves remain in the scene and are individually raycast-selectable for subsequent cuts.
- Newly cut halves receive a small settling/bounce impulse; they remain cuttable after settling.
- Replaced cap materials are disposed during recursive cuts.
- Three.js is a pinned npm dependency and Vite provides a reproducible build entry point; no CDN import map is required.

## Current limitations

- The v0.5 splitter welds cut-boundary coordinates, requires one closed degree-2 contour, triangulates the cap with Three.js ShapeUtils ear clipping, removes degenerate/duplicate triangles, and keeps cap normals separate from surface shading. Unsupported, branching, open or multi-loop contours are rejected rather than emitted as broken fragments. This is not a general Boolean kernel: coplanar/near-tangent cuts and complex multi-contour solids still require dedicated validation.
- The physics remains a lightweight custom settling model, not a full rigid-body solver. OBB contacts are conservative bounds, not exact triangle-mesh contacts; irregular fragments can still have false-positive contacts. There is no full friction model, angular collision impulse, or guaranteed stable stacking.
- The OBB implementation assumes the cuttable parent hierarchy has no shear (the current game uses an unscaled parent); arbitrary nested non-uniform parent transforms need separate handling.
- Jelly response is a short squash-and-rebound scale deformation, not a volumetric soft-body simulation.
- Sound is synthesized with Web Audio as a prototype, not recorded studio ASMR. Browser/device latency, speaker response and perceived synchronization still require hands-on validation.
- The automated suite now includes real splitter tests for closed edge incidence, degenerate triangles, volume conservation and recursive cuts, alongside source-level checks. It still does not replace broad material/plane fuzzing or browser/device interaction tests.
- Douyin mini-site packaging, platform preview, device testing and publication are not yet completed.

## Verification status

Latest verified branch head: `a634cb8647f81817421e9986529f5e039925b9da`.

- Push CI run `51925256306`: 15 tests passed, 0 failed; Vite production build succeeded.
- Pull request CI run `51925263307`: 15 tests passed, 0 failed; Vite production build succeeded.
- Geometry tests exercise closed edge incidence, degenerate-face absence, volume conservation and recursive cuts for sphere/icosahedron/box/cylinder/cone fixtures. OBB tests exercise separated thin pieces, rotated overlap and floor support.
- These are Node/Three.js tests and a Vite build. They do not prove browser rendering, touch feel, real-time audio quality, physical-device performance or Douyin runtime compatibility.

## 入库记录（2026-12-26）

- 来源：用户提供的 `asmr-slicing-douyin-h5-v0.2.zip`（12,462 字节，SHA256 `bb77e13f5f08a70c50d0d6254380b38acde2b52da01f608d36ddd790880b5c8f`），原始 ZIP 只读保留、未覆盖；本仓库为其解压内容提交 main。
- 未验证项：未真机实测、未上传抖音小站、未投稿发布；自动化测试仍需由 CI 实际运行确认，且不等同于浏览器/设备测试。抖音小站打包、平台预览与发布均未完成。
