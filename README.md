# nitro-ui-filament

High-performance Google Filament game scenes for [NitroUI](https://github.com/margelo/nitro-ui) (Margelo): a declarative poker table/card/chip scene graph, a deterministic fixed-step animation engine, instanced draw lists, a frame profiler with quality auto-degrade — rendered by a **native Swift/Kotlin/C++ Filament engine** (Metal on iOS, Vulkan on Android), with a **deterministic TypeScript fallback renderer** for CI/tests/web.

Used by the StackBluff NitroUI mobile port (`frontend/apps/mobile-nitro`).

## Layout

- `src/core/` — renderer-agnostic core: types, geometry, fixed-step animation (`Timeline`, tracks), scene animator (`PokerSceneAnimator`), fallback renderer + profiler, Canvas2D debug painter.
- `src/react/FilamentView.tsx` — NitroUI host view (`registerView('FilamentCanvas', …)`); pushes scene JSON on state change + animation-program JSON on events. JS never sits in the frame loop.
- `src/specs/FilamentCanvas.nitro.ts` — Nitro spec; `nitro-ui prepare` regenerates bindings from it.
- `native/cpp/` — `FilamentTableScene` (C++17): parses the same scene JSON, renders instanced meshes (felt disc, rail ring, card boxes, 24-seg chip cylinders) via `InstanceBuffer`, runs deal/bet/reveal/showdown/collect tweens on the render thread.
- `native/ios/` — `CAMetalLayer` host view + `HybridFilamentCanvas` spec implementation (`CADisplayLink`, 30–120Hz).
- `native/android/` — `SurfaceView` host + JNI bridge + render loop.
- `native/materials/*.mat` — felt/card/chip/rail shaders, compiled with real `matc` (`--platform all --api all --feature-level 1`, Filament 1.81.1).
- `nitrogen/generated/shared/javascript/` — dev stub so the package typechecks/tests without a native toolchain; **regenerated** (git-ignored in real modules) by `nitro-ui prepare`.

## Performance contract

- ≤ 8 instanced draw calls on a full 9-handed table (verified on device and in `tests/`).
- Fixed 120Hz sim substeps; zero allocation in `buildDraws` after warm-up (pooled entries keep identity).
- Quality tiers `ultra/high/medium/low` (pixel-ratio cap, shadow size, chip cap, particles, budget); auto-degrade when p95 > budget × 1.15 over 60 frames.
- Scene JSON is pushed on **state change only**; animation programs run natively from `programJson`.

## Native setup

```sh
./scripts/fetch-filament.sh            # pins Filament 1.81.1 libs + matc
# iOS: Xcode links native/ios + Filament iOS libs (see app's nitro-ui.json / Package.swift wiring)
# Android: CMake (native/CMakeLists.txt) builds libnitrofilament with FILAMENT_DIST set
```

## Tests

```sh
bun test tests/   # 46 tests: geometry/PWA parity, animation determinism, scene, renderer+profiler, canvas2d
```

A headless Metal smoke harness (engine → 6 instanced groups → 30 frames → stats) is documented in the StackBluff repo (`frontend/apps/mobile-nitro/README.md`): `SMOKE OK frames=30 … {"drawCalls":6,"instances":98,"triangles":1560}`.


## On-device Android verification (2026-12-10)

Built into `frontend/apps/mobile-nitro` (StackBluff) and run on a clean
API-36 arm64 AVD (SwiftShader Vulkan): login -> lobby (real backend data)
-> table. The Filament scene renders the felt disc + rail ring at full
table width in portrait. Three native fixes came out of this proof:

- **Render thread adoption**: frames now render on the UI thread via
  `Choreographer` (`RenderLoop.kt`). A dedicated render thread aborts in
  Filament's JobSystem (`getState: This thread has not been adopted`)
  because only the engine-creating (main) thread is adopted.
- **Viewport pixels**: Android resize passes physical pixels exactly once
  (no double density scaling); an oversized viewport projects the image
  center outside the swapchain and renders black.
- **Physical light units + portrait framing**: feature-level 1 engines
  need lux-scale directional intensities (key 100000, fill 30000) —
  legacy values (3.2/1.1) render black. `resize()` keeps a constant
  ~64 deg horizontal FOV so the table stays framed in portrait.

The app's WebSocket transport initially could not connect on-device:
NitroUI ships no `WebSocket` global on Android. That is now fixed by the
companion workspace package `nitro-ui-websocket` (native RFC 6455 client
+ polyfill); the table reaches `connected`, `join_table` buy-in applies,
and live state updates arrive — see that package's README.
