/**
 * nitro-ui-filament — Google Filament game scenes for NitroUI.
 *
 * Entry point re-exports the renderer-agnostic core (scene graph, geometry,
 * deterministic animation, fallback renderer, profiler). The React/NitroUI
 * view (`FilamentView`) lives in the `./react` subpath so core consumers
 * (tests, tooling, headless simulation) never pull in the native runtime.
 */
export * from './core/index';
