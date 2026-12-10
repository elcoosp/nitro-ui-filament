#pragma once

#ifdef __cplusplus
extern "C" {
#endif

// Opaque scene handle. One handle per FilamentCanvas view.
typedef struct FilamentSceneHandle FilamentSceneHandle;

/** Creates a scene on a native surface: CAMetalLayer* (iOS) or ANativeWindow* (Android). */
FilamentSceneHandle* filament_scene_create(void* nativeWindow, const char* tier);
void filament_scene_destroy(FilamentSceneHandle* handle);
void filament_scene_resize(FilamentSceneHandle* handle, float widthPoints, float heightPoints, float scale);
void filament_scene_set_json(FilamentSceneHandle* handle, const char* json);
void filament_scene_play_program(FilamentSceneHandle* handle, const char* json);
void filament_scene_set_quality(FilamentSceneHandle* handle, const char* tier);
void filament_scene_set_felt_color(FilamentSceneHandle* handle, unsigned int rgba);
/** Renders one frame. Returns CPU frame time in ms; nowNs from the platform clock. */
float filament_scene_render_frame(FilamentSceneHandle* handle, unsigned long long nowNs);
/** Writes stats JSON into `out` (capacity outCapacity). Returns bytes written. */
int filament_scene_stats_json(FilamentSceneHandle* handle, char* out, int outCapacity);

#ifdef __cplusplus
}
#endif
