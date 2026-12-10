#pragma once

#include <array>
#include <cstdint>
#include <string>
#include <vector>

namespace filament {
class Engine;
class Renderer;
class View;
class Scene;
class SwapChain;
class Material;
class MaterialInstance;
class VertexBuffer;
class IndexBuffer;
class InstanceBuffer;
class Camera;
} // namespace filament

#include <utils/Entity.h>

namespace nitrofilament {

enum class PrimKind { Felt, Rail, Card, Chip, Deck, Marker, Particle, Unknown };

struct DrawInstance {
    PrimKind kind = PrimKind::Unknown;
    std::array<float, 3> position{0.f, 0.f, 0.f};
    float rotY = 0.f;
    float rotX = 0.f;
    float scale = 1.f;
    uint32_t color = 0xffffffffu;
    float opacity = 1.f;
    std::string group;
    bool faceUp = false;
    bool highlighted = false;
    int chipDenom = 0;
    char rank = '?';
    char suit = '?';
};

struct AnimTween {
    size_t drawIndex = 0;
    std::array<float, 3> fromPos{0, 0, 0};
    std::array<float, 3> toPos{0, 0, 0};
    float fromRotX = 0.f, toRotX = 0.f;
    float fromScale = 1.f, toScale = 1.f;
    float arc = 0.f;
    uint64_t startNs = 0;
    uint64_t durationNs = 1;
    int ease = 0; // 0 cubic-out, 1 cubic-in-out, 2 overshoot
};

struct FrameStats {
    float frameTimeMs = 0.f;
    int drawCalls = 0;
    int instances = 0;
    int triangles = 0;
    std::string tier = "high";
};

/**
 * Native Google Filament table scene.
 *
 * Consumes the same scene JSON the TypeScript PokerSceneAnimator emits
 * ({description, draws[..]}) and renders it with instanced meshes:
 * ellipse felt, rail ring, card boxes, chip cylinders. Animation programs
 * (deal/bet/reveal/showdown/collect) run here on the render thread so the
 * JS thread never sits in the frame loop.
 *
 * Platform notes:
 * - iOS: `nativeWindow` is a CAMetalLayer* (Metal backend).
 * - Android: `nativeWindow` is an ANativeWindow* (Vulkan, OpenGL fallback).
 */
class FilamentTableScene {
public:
    FilamentTableScene() = default;
    ~FilamentTableScene();

    FilamentTableScene(const FilamentTableScene&) = delete;
    FilamentTableScene& operator=(const FilamentTableScene&) = delete;

    bool init(void* nativeWindow, const std::string& tier);
    void destroy();
    bool initialized() const { return engine_ != nullptr; }

    void resize(float widthPoints, float heightPoints, float scale);
    void setQuality(const std::string& tier) { tier_ = tier; }
    void setFeltColor(uint32_t rgba);
    void setSceneJson(const std::string& json);
    void playProgramJson(const std::string& json);

    /** Renders one frame; returns measured CPU frame time in ms. */
    float renderFrame(uint64_t nowNs);
    FrameStats stats() const { return stats_; }

private:
    void buildMeshes();
    void buildLightsAndCamera();
    void rebuildRenderables();
    void rebuildRenderablesTransformsOnly();
    void updateTweens(uint64_t nowNs);
    filament::MaterialInstance* materialFor(PrimKind kind, const DrawInstance& draw);

    filament::Engine* engine_ = nullptr;
    filament::Renderer* renderer_ = nullptr;
    filament::View* view_ = nullptr;
    filament::Scene* scene_ = nullptr;
    filament::SwapChain* swapChain_ = nullptr;
    filament::Camera* camera_ = nullptr;
    bool hasFeltOverride_ = false;
    uint32_t feltOverride_ = 0;
    utils::Entity cameraEntity_;
    std::vector<AnimTween> tweens_;

    filament::VertexBuffer* feltVb_ = nullptr;
    filament::IndexBuffer* feltIb_ = nullptr;
    filament::VertexBuffer* railVb_ = nullptr;
    filament::IndexBuffer* railIb_ = nullptr;
    filament::VertexBuffer* cardVb_ = nullptr;
    filament::IndexBuffer* cardIb_ = nullptr;
    filament::VertexBuffer* chipVb_ = nullptr;
    filament::IndexBuffer* chipIb_ = nullptr;
    filament::VertexBuffer* deckVb_ = nullptr;
    filament::IndexBuffer* deckIb_ = nullptr;

    filament::Material* feltMaterial_ = nullptr;
    filament::Material* railMaterial_ = nullptr;
    filament::Material* cardMaterial_ = nullptr;
    filament::Material* chipMaterial_ = nullptr;

    std::vector<utils::Entity> groupEntities_;
    std::vector<filament::InstanceBuffer*> groupBuffers_;
    std::vector<filament::MaterialInstance*> groupMaterialInstances_;
    std::vector<DrawInstance> draws_;
    std::vector<DrawInstance> animated_; // per-instance live transforms (tween state)
    std::string tier_ = "high";
    FrameStats stats_;
    uint64_t lastFrameNs_ = 0;
    bool started_ = false;
};

} // namespace nitrofilament
