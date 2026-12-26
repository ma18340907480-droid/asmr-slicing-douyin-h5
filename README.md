# ASMR Slicing · H5 Prototype v0.4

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

## v0.4 changes

- Added combo streak and score feedback; rapid successful cuts increase the multiplier.
- Improved fragment floor contact using transformed geometry bounding spheres rather than mesh-origin height, with stronger damping and settling.
- Added approximate fragment-to-fragment sphere contacts, positional overlap correction and damped bounce impulses.
- Jelly fragments receive a short squash-and-rebound deformation after each cut.
- Cut audio varies by material and combo intensity.
- Added GitHub Actions checks for the Node regression suite and Vite production build.

## v0.2 baseline changes

- A successful cut replaces the selected mesh with two real mesh halves.
- Both halves remain in the scene and are individually raycast-selectable for subsequent cuts.
- Newly cut halves receive a small settling/bounce impulse; they remain cuttable after settling.
- Replaced cap materials are disposed during recursive cuts.
- Three.js is a pinned npm dependency and Vite provides a reproducible build entry point; no CDN import map is required.

## Current limitations

- The v0.5 splitter welds cut-boundary coordinates, requires one closed degree-2 contour, triangulates the cap with Three.js ShapeUtils ear clipping, removes degenerate/duplicate triangles, and keeps cap normals separate from surface shading. Unsupported, branching, open or multi-loop contours are rejected rather than emitted as broken fragments. This is not a general Boolean kernel: coplanar/near-tangent cuts and complex multi-contour solids still require dedicated validation.
- The physics is a lightweight custom settling model, not a full rigid-body solver. Floor contact and fragment-to-fragment contact both use bounding spheres; this can create false contacts for irregular fragments. Collision resolution is approximate and does not provide precise mesh contact, friction or stable stacking.
- Jelly response is a short squash-and-rebound scale deformation, not a volumetric soft-body simulation.
- Sound is synthesized with Web Audio as a prototype, not recorded studio ASMR.
- The automated suite now includes real splitter tests for closed edge incidence, degenerate triangles, volume conservation and recursive cuts, alongside source-level checks. It still does not replace broad material/plane fuzzing or browser/device interaction tests.
- Douyin mini-site packaging, platform preview, device testing and publication are not yet completed.

## Verification status

GitHub Actions is configured to run `npm install`, `npm test` and `npm run build` on pushes to `main` and `feat/**`, and on pull requests targeting `main`. A workflow being configured does not mean a run has passed; check the PR's Checks tab for the actual result.

## 入库记录（2026-12-26）

- 来源：用户提供的 `asmr-slicing-douyin-h5-v0.2.zip`（12,462 字节，SHA256 `bb77e13f5f08a70c50d0d6254380b38acde2b52da01f608d36ddd790880b5c8f`），原始 ZIP 只读保留、未覆盖；本仓库为其解压内容提交 main。
- 未验证项：未真机实测、未上传抖音小站、未投稿发布；自动化测试仍需由 CI 实际运行确认，且不等同于浏览器/设备测试。抖音小站打包、平台预览与发布均未完成。
