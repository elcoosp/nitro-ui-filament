// JNI bindings: FilamentCanvasView (Kotlin) -> filament_bridge (C++).
#include <jni.h>
#include <android/native_window_jni.h>

#include "include/filament_bridge.h"

extern "C" {

JNIEXPORT jlong JNICALL
Java_com_margelo_nitro_filament_FilamentCanvasView_nativeSceneCreate(JNIEnv* env, jobject, jobject surface, jstring tier) {
    const char* t = tier ? env->GetStringUTFChars(tier, nullptr) : "high";
    ANativeWindow* window = ANativeWindow_fromSurface(env, surface);
    FilamentSceneHandle* h = filament_scene_create(window, t);
    ANativeWindow_release(window);
    if (tier) env->ReleaseStringUTFChars(tier, t);
    return reinterpret_cast<jlong>(h);
}

JNIEXPORT void JNICALL
Java_com_margelo_nitro_filament_FilamentCanvasView_nativeSceneDestroy(JNIEnv*, jobject, jlong handle) {
    filament_scene_destroy(reinterpret_cast<FilamentSceneHandle*>(handle));
}

JNIEXPORT void JNICALL
Java_com_margelo_nitro_filament_FilamentCanvasView_nativeSceneResize(JNIEnv*, jobject, jlong handle, jfloat w, jfloat h, jfloat scale) {
    filament_scene_resize(reinterpret_cast<FilamentSceneHandle*>(handle), w, h, scale);
}

JNIEXPORT void JNICALL
Java_com_margelo_nitro_filament_FilamentCanvasView_nativeSceneSetJson(JNIEnv* env, jobject, jlong handle, jstring json) {
    const char* j = env->GetStringUTFChars(json, nullptr);
    filament_scene_set_json(reinterpret_cast<FilamentSceneHandle*>(handle), j);
    env->ReleaseStringUTFChars(json, j);
}

JNIEXPORT void JNICALL
Java_com_margelo_nitro_filament_FilamentCanvasView_nativeScenePlayProgram(JNIEnv* env, jobject, jlong handle, jstring json) {
    const char* j = env->GetStringUTFChars(json, nullptr);
    filament_scene_play_program(reinterpret_cast<FilamentSceneHandle*>(handle), j);
    env->ReleaseStringUTFChars(json, j);
}

JNIEXPORT void JNICALL
Java_com_margelo_nitro_filament_FilamentCanvasView_nativeSceneSetFeltColor(JNIEnv*, jobject, jlong handle, jlong rgba) {
    filament_scene_set_felt_color(reinterpret_cast<FilamentSceneHandle*>(handle), static_cast<unsigned int>(rgba));
}

JNIEXPORT void JNICALL
Java_com_margelo_nitro_filament_FilamentCanvasView_nativeSceneSetQuality(JNIEnv* env, jobject, jlong handle, jstring tier) {
    const char* t = env->GetStringUTFChars(tier, nullptr);
    filament_scene_set_quality(reinterpret_cast<FilamentSceneHandle*>(handle), t);
    env->ReleaseStringUTFChars(tier, t);
}

JNIEXPORT jfloat JNICALL
Java_com_margelo_nitro_filament_FilamentCanvasView_nativeSceneRenderFrame(JNIEnv*, jobject, jlong handle, jlong nowNs) {
    return filament_scene_render_frame(reinterpret_cast<FilamentSceneHandle*>(handle), static_cast<unsigned long long>(nowNs));
}

JNIEXPORT jstring JNICALL
Java_com_margelo_nitro_filament_FilamentCanvasView_nativeSceneStatsJson(JNIEnv* env, jobject, jlong handle) {
    char buf[512];
    int n = filament_scene_stats_json(reinterpret_cast<FilamentSceneHandle*>(handle), buf, sizeof(buf));
    if (n <= 0) return env->NewStringUTF("{}");
    buf[sizeof(buf) - 1] = '\0';
    return env->NewStringUTF(buf);
}

} // extern "C"
