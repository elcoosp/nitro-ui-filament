#include "include/filament_bridge.h"
#include "FilamentTableScene.hpp"

#include <cstdio>
#include <cstring>
#include <string>

struct FilamentSceneHandle {
    nitrofilament::FilamentTableScene scene;
};

extern "C" {

FilamentSceneHandle* filament_scene_create(void* nativeWindow, const char* tier) {
    auto* handle = new FilamentSceneHandle();
    if (!handle->scene.init(nativeWindow, tier ? tier : "high")) {
        handle->scene.destroy();
        return handle; // keep a valid no-op handle; renderFrame stays inert
    }
    return handle;
}

void filament_scene_destroy(FilamentSceneHandle* handle) {
    if (!handle) return;
    handle->scene.destroy();
    delete handle;
}

void filament_scene_resize(FilamentSceneHandle* handle, float w, float h, float scale) {
    if (handle) handle->scene.resize(w, h, scale);
}

void filament_scene_set_json(FilamentSceneHandle* handle, const char* json) {
    if (handle && json) handle->scene.setSceneJson(json);
}

void filament_scene_play_program(FilamentSceneHandle* handle, const char* json) {
    if (handle && json) handle->scene.playProgramJson(json);
}

void filament_scene_set_felt_color(FilamentSceneHandle* handle, unsigned int rgba) {
    if (handle) handle->scene.setFeltColor(static_cast<uint32_t>(rgba));
}

void filament_scene_set_quality(FilamentSceneHandle* handle, const char* tier) {
    if (handle && tier) handle->scene.setQuality(tier);
}

float filament_scene_render_frame(FilamentSceneHandle* handle, unsigned long long nowNs) {
    if (!handle) return 0.f;
    return handle->scene.renderFrame(static_cast<uint64_t>(nowNs));
}

int filament_scene_stats_json(FilamentSceneHandle* handle, char* out, int outCapacity) {
    if (!handle || !out || outCapacity <= 0) return 0;
    auto s = handle->scene.stats();
    int n = std::snprintf(out, static_cast<size_t>(outCapacity),
        "{\"frameTimeMs\":%.3f,\"drawCalls\":%d,\"instances\":%d,\"triangles\":%d,\"tier\":\"%s\"}",
        static_cast<double>(s.frameTimeMs), s.drawCalls, s.instances, s.triangles, s.tier.c_str());
    return n < 0 ? 0 : n;
}

} // extern "C"
