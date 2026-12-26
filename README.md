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

Run source-level regression checks:

```bash
npm test
```

## v0.4 changes

- Added combo streak and score feedback; rapid successful cuts increase the multiplier.
- Improved fragment floor contact using transformed geometry bounding spheres rather than mesh-origin height, with stronger damping and settling.
- Jelly fragments receive a short squash-and-rebound deformation after each cut.
- Cut audio now varies by material and combo intensity.

## v0.2 baseline changes

- A successful cut replaces the selected mesh with two real mesh halves.
- Both halves remain in the scene and are individually raycast-selectable for subsequent cuts.
- Newly cut halves receive a small settling/bounce impulse; they remain cuttable after settling.
- Replaced cap materials are disposed during recursive cuts.
- Three.js is now a pinned npm dependency and Vite provides a reproducible build entry point; no CDN import map is required.

## Current limitations

- The cap builder sorts the intersection contour as one convex loop. It is intended for convex/simple closed meshes; concave meshes, holes and disconnected cut contours need a robust polygon triangulator.
- The physics remains a lightweight custom settling model, not a full rigid-body solver. Bounding-sphere floor contact is approximate; pieces do not collide with each other.
- Jelly response is a short squash-and-rebound scale deformation, not a volumetric soft-body simulation.
- Sound is synthesized with Web Audio as a prototype, not recorded studio ASMR.
- The automated tests are source-level regression checks, not geometric correctness tests or browser/device tests.
- Douyin mini-site packaging, platform preview, device testing and publication are not yet completed.

## 入库记录（2026-12-26）

- 来源：用户提供的 `asmr-slicing-douyin-h5-v0.2.zip`（12,462 字节，SHA256 `bb77e13f5f08a70c50d0d6254380b38acde2b52da01f608d36ddd790880b5c8f`），原始 ZIP 只读保留、未覆盖；本仓库为其解压内容提交 main。
- 未验证项：未真机实测、未上传抖音小站、未投稿发布；自动化测试为源码级回归检查，非浏览器/设备测试。抖音小站打包、平台预览与发布均未完成（见上方 Current limitations）。
