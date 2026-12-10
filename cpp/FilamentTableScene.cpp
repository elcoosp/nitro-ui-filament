// FilamentTableScene — native Google Filament renderer for nitro-ui-filament.
//
// Consumes the scene JSON produced by PokerSceneAnimator.toJSON():
//   { "description": { "feltColor": N, "railColor": N, "camera": {...}, "lights": {...} },
//     "draws": [ {kind, position[3], rotY, rotX, scale, color, opacity, group, faceUp, highlighted, chipDenom, card{rank,suit}} ],
//     "time": 0 }
// and animation programs via playProgramJson: {"kind":"deal"|"bet"|"reveal"|"showdown"|"collect"}.
//
// Materials are compiled .mat packages embedded by CMake (matc + xxd) as
// kFeltMat/kRailMat/kCardMat/kChipMat byte arrays. Requires Filament >= 1.60
// headers/libs on the include/link path (see scripts/fetch-filament.sh).

#include "FilamentTableScene.hpp"

#include <filament/Camera.h>
#include <filament/Engine.h>
#include <filament/IndexBuffer.h>
#include <filament/InstanceBuffer.h>
#include <filament/LightManager.h>
#include <filament/Material.h>
#include <filament/MaterialInstance.h>
#include <filament/RenderableManager.h>
#include <filament/Renderer.h>
#include <filament/Scene.h>
#include <filament/TransformManager.h>
#include <filament/VertexBuffer.h>
#include <filament/View.h>
#include <filament/Viewport.h>
#include <backend/BufferDescriptor.h>
#include <math/vec3.h>
#include <math/vec4.h>
#include <utils/Entity.h>
#if defined(__ANDROID__)
#include <android/native_window.h>
#endif
#include <utils/EntityManager.h>

#include <algorithm>
#include <cstdio>
#include <chrono>
#include <cmath>
#include <cstring>
#include <map>
#include <string>
#include <utility>
#include <vector>

// Embedded material packages (generated at build time by CMake from native/materials/*.mat).
extern const uint8_t kFeltMat[];
extern const size_t kFeltMatSize;
extern const uint8_t kRailMat[];
extern const size_t kRailMatSize;
extern const uint8_t kCardMat[];
extern const size_t kCardMatSize;
extern const uint8_t kChipMat[];
extern const size_t kChipMatSize;

namespace nitrofilament {
namespace {

using namespace filament;

// Table constants — MUST stay in sync with src/core/geometry.ts DEFAULT_DIMENSIONS.
constexpr float kTableHeight = 0.78f;
constexpr float kFeltRx = 1.45f;
constexpr float kFeltRz = 0.78f;
constexpr float kRailWidth = 0.16f;
constexpr std::array<float, 3> kDeckPos = {kFeltRx * 0.62f, kTableHeight + 0.01f, -kFeltRz * 0.45f};
constexpr std::array<float, 3> kPotPos = {0.f, kTableHeight + 0.002f, -0.22f};
constexpr std::array<float, 3> kHeroCollectPos = {0.f, kTableHeight + 0.002f, 0.62f};

struct Vertex {
    float x, y, z;
    float nx, ny, nz;
    float u, v;
};

math::float4 srgbToLinear(uint32_t rgba) {
    auto lin = [](uint32_t c) {
        float s = static_cast<float>(c) / 255.f;
        return s <= 0.04045f ? s / 12.92f : std::pow((s + 0.055f) / 1.055f, 2.4f);
    };
    return math::float4{
        lin((rgba >> 24) & 0xffu),
        lin((rgba >> 16) & 0xffu),
        lin((rgba >> 8) & 0xffu),
        static_cast<float>(rgba & 0xffu) / 255.f};
}

math::mat4f compose(float px, float py, float pz, float rotY, float rotX, float scale) {
    const float cy = std::cos(rotY), sy = std::sin(rotY);
    const float cx = std::cos(rotX), sx = std::sin(rotX);
    // M = T * Ry * Rx * S (column-major math::mat4f storage)
    math::mat4f m;
    m[0] = math::float4{cy * scale, 0.f, -sy * scale, 0.f};
    m[1] = math::float4{sy * sx * scale, cx * scale, cy * sx * scale, 0.f};
    m[2] = math::float4{sy * cx * scale, -sx * scale, cy * cx * scale, 0.f};
    m[3] = math::float4{px, py, pz, 1.f};
    return m;
}

float easeOutCubic(float t) { const float u = 1.f - t; return 1.f - u * u * u; }
float easeInOutCubic(float t) { return t < 0.5f ? 4.f * t * t * t : 1.f - std::pow(-2.f * t + 2.f, 3.f) / 2.f; }
float clamp01(float t) { return t < 0.f ? 0.f : (t > 1.f ? 1.f : t); }

// ── Minimal JSON parser (scene documents only; no external dependency) ─────
struct Json {
    enum class Type { Null, Bool, Number, String, Array, Object } type = Type::Null;
    bool boolean = false;
    double number = 0;
    std::string str;
    std::vector<Json> items;
    std::vector<std::pair<std::string, Json>> fields;

    const Json* find(const char* key) const {
        if (type != Type::Object) return nullptr;
        for (const auto& f : fields) if (f.first == key) return &f.second;
        return nullptr;
    }
    double num(double fallback = 0) const { return type == Type::Number ? number : fallback; }
    std::string string(const std::string& fallback = "") const { return type == Type::String ? str : fallback; }
    bool booleanValue(bool fallback = false) const { return type == Type::Bool ? boolean : fallback; }
};

struct JsonParser {
    const char* p;
    const char* end;
    bool ok = true;

    void skipWs() { while (p < end && (*p == ' ' || *p == '\n' || *p == '\t' || *p == '\r')) ++p; }

    Json parseValue() {
        Json v;
        skipWs();
        if (p >= end) { ok = false; return v; }
        char c = *p;
        if (c == '{') {
            v.type = Json::Type::Object;
            ++p; skipWs();
            if (p < end && *p == '}') { ++p; return v; }
            while (ok && p < end) {
                Json key = parseValue();
                if (key.type != Json::Type::String) { ok = false; break; }
                skipWs();
                if (p >= end || *p != ':') { ok = false; break; }
                ++p;
                Json val = parseValue();
                v.fields.emplace_back(std::move(key.str), std::move(val));
                skipWs();
                if (p < end && *p == ',') { ++p; continue; }
                if (p < end && *p == '}') { ++p; break; }
                ok = false;
            }
            return v;
        }
        if (c == '[') {
            v.type = Json::Type::Array;
            ++p; skipWs();
            if (p < end && *p == ']') { ++p; return v; }
            while (ok && p < end) {
                v.items.push_back(parseValue());
                skipWs();
                if (p < end && *p == ',') { ++p; continue; }
                if (p < end && *p == ']') { ++p; break; }
                ok = false;
            }
            return v;
        }
        if (c == '"') {
            v.type = Json::Type::String;
            ++p;
            while (p < end && *p != '"') {
                if (*p == '\\' && p + 1 < end) {
                    ++p;
                    switch (*p) {
                        case 'n': v.str += '\n'; break;
                        case 't': v.str += '\t'; break;
                        case 'r': v.str += '\r'; break;
                        default: v.str += *p; break;
                    }
                    ++p;
                } else {
                    v.str += *p++;
                }
            }
            if (p < end) ++p; else ok = false;
            return v;
        }
        if (c == 't') { expectLit("true"); v.type = Json::Type::Bool; v.boolean = true; return v; }
        if (c == 'f') { expectLit("false"); v.type = Json::Type::Bool; v.boolean = false; return v; }
        if (c == 'n') { expectLit("null"); return v; }
        v.type = Json::Type::Number;
        char* tail = nullptr;
        v.number = std::strtod(p, &tail);
        if (tail == p) { ok = false; return v; }
        p = tail;
        return v;
    }

    void expectLit(const char* lit) {
        size_t n = std::strlen(lit);
        if (static_cast<size_t>(end - p) < n || std::strncmp(p, lit, n) != 0) { ok = false; return; }
        p += n;
    }
};

Json parseJson(const std::string& text) {
    JsonParser parser{text.data(), text.data() + text.size()};
    Json v = parser.parseValue();
    if (!parser.ok) return Json{};
    return v;
}

PrimKind kindFromString(const std::string& s) {
    if (s == "felt") return PrimKind::Felt;
    if (s == "rail") return PrimKind::Rail;
    if (s == "card") return PrimKind::Card;
    if (s == "chip") return PrimKind::Chip;
    if (s == "deck") return PrimKind::Deck;
    if (s == "seat-marker") return PrimKind::Marker;
    if (s == "particle") return PrimKind::Particle;
    return PrimKind::Unknown;
}

struct RuntimeVertex {
    float x, y, z;
    float tx, ty, tz, tw; // Filament TANGENTS: frame quaternion (x,y,z,w)
    float u, v;
};

// Normal -> tangent-frame quaternion (columns: tangent, bitangent, normal).
std::array<float, 4> normalToQuat(float nx, float ny, float nz) {
    float len = std::sqrt(nx * nx + ny * ny + nz * nz);
    if (len < 1e-8f) return {0.f, 0.f, 0.f, 1.f};
    nx /= len; ny /= len; nz /= len;
    // Tangent = normalize(cross(arbitrary, normal)).
    float ax = std::abs(ny) < 0.9f ? 0.f : 1.f;
    float ay = std::abs(ny) < 0.9f ? 1.f : 0.f;
    float tx = ay * nz - 0.f * ny;
    float ty = 0.f * nx - ax * nz;
    float tz = ax * ny - ay * nx;
    float tl = std::sqrt(tx * tx + ty * ty + tz * tz);
    if (tl < 1e-8f) return {0.f, 0.f, 0.f, 1.f};
    tx /= tl; ty /= tl; tz /= tl;
    // Bitangent = cross(normal, tangent).
    float bx = ny * tz - nz * ty;
    float by = nz * tx - nx * tz;
    float bz = nx * ty - ny * tx;
    // Rotation matrix columns X=t, Y=b, Z=n -> quaternion (x,y,z,w).
    float m00 = tx, m01 = bx, m02 = nx;
    float m10 = ty, m11 = by, m12 = ny;
    float m20 = tz, m21 = bz, m22 = nz;
    float trace = m00 + m11 + m22;
    std::array<float, 4> q;
    if (trace > 0.f) {
        float s = std::sqrt(trace + 1.f) * 2.f;
        q = {(m21 - m12) / s, (m02 - m20) / s, (m10 - m01) / s, 0.25f * s};
    } else if (m00 > m11 && m00 > m22) {
        float s = std::sqrt(1.f + m00 - m11 - m22) * 2.f;
        q = {0.25f * s, (m01 + m10) / s, (m02 + m20) / s, (m21 - m12) / s};
    } else if (m11 > m22) {
        float s = std::sqrt(1.f + m11 - m00 - m22) * 2.f;
        q = {(m01 + m10) / s, 0.25f * s, (m12 + m21) / s, (m02 - m20) / s};
    } else {
        float s = std::sqrt(1.f + m22 - m00 - m11) * 2.f;
        q = {(m02 + m20) / s, (m12 + m21) / s, 0.25f * s, (m10 - m01) / s};
    }
    float ql = std::sqrt(q[0] * q[0] + q[1] * q[1] + q[2] * q[2] + q[3] * q[3]);
    if (ql > 1e-8f) { q[0] /= ql; q[1] /= ql; q[2] /= ql; q[3] /= ql; }
    return q;
}

VertexBuffer* makeVertexBuffer(Engine* engine, const std::vector<Vertex>& verts) {
    auto* copy = new std::vector<RuntimeVertex>();
    copy->reserve(verts.size());
    for (const Vertex& v : verts) {
        auto q = normalToQuat(v.nx, v.ny, v.nz);
        copy->push_back(RuntimeVertex{v.x, v.y, v.z, q[0], q[1], q[2], q[3], v.u, v.v});
    }
    VertexBuffer* vb = VertexBuffer::Builder()
        .vertexCount(static_cast<uint32_t>(copy->size()))
        .bufferCount(1)
        .attribute(VertexAttribute::POSITION, 0, VertexBuffer::AttributeType::FLOAT3,
                   offsetof(RuntimeVertex, x), sizeof(RuntimeVertex))
        .attribute(VertexAttribute::TANGENTS, 0, VertexBuffer::AttributeType::FLOAT4,
                   offsetof(RuntimeVertex, tx), sizeof(RuntimeVertex))
        .attribute(VertexAttribute::UV0, 0, VertexBuffer::AttributeType::FLOAT2,
                   offsetof(RuntimeVertex, u), sizeof(RuntimeVertex))
        .build(*engine);
    vb->setBufferAt(*engine, 0, backend::BufferDescriptor(
        copy->data(), sizeof(RuntimeVertex) * copy->size(),
        [](void* buffer, unsigned long size, void* user) { delete static_cast<std::vector<RuntimeVertex>*>(user); }, copy));
    return vb;
}

IndexBuffer* makeIndexBuffer(Engine* engine, const std::vector<uint16_t>& indices) {
    auto* copy = new std::vector<uint16_t>(indices);
    IndexBuffer* ib = IndexBuffer::Builder()
        .bufferType(IndexBuffer::IndexType::USHORT)
        .indexCount(static_cast<uint32_t>(indices.size()))
        .build(*engine);
    ib->setBuffer(*engine, backend::BufferDescriptor(
        copy->data(), sizeof(uint16_t) * copy->size(),
        [](void* buffer, unsigned long size, void* user) { delete static_cast<std::vector<uint16_t>*>(user); }, copy));
    return ib;
}

void buildBoxMesh(std::vector<Vertex>& verts, std::vector<uint16_t>& idx,
                  float w, float h, float d, bool topUvFull) {
    const float hx = w / 2, hy = h / 2, hz = d / 2;
    struct Face { float n[3]; float c[4][3]; float uv[4][2]; };
    const Face faces[6] = {
        {{0, 1, 0},  {{-hx, hy, -hz}, {hx, hy, -hz}, {hx, hy, hz}, {-hx, hy, hz}}, {{0, 0}, {1, 0}, {1, 1}, {0, 1}}},
        {{0, -1, 0}, {{-hx, -hy, hz}, {hx, -hy, hz}, {hx, -hy, -hz}, {-hx, -hy, -hz}}, {{0, 0}, {1, 0}, {1, 1}, {0, 1}}},
        {{0, 0, 1},  {{-hx, -hy, hz}, {-hx, hy, hz}, {hx, hy, hz}, {hx, -hy, hz}}, {{0, 0}, {0, 1}, {1, 1}, {1, 0}}},
        {{0, 0, -1}, {{hx, -hy, -hz}, {hx, hy, -hz}, {-hx, hy, -hz}, {-hx, -hy, -hz}}, {{0, 0}, {0, 1}, {1, 1}, {1, 0}}},
        {{1, 0, 0},  {{hx, -hy, hz}, {hx, hy, hz}, {hx, hy, -hz}, {hx, -hy, -hz}}, {{0, 0}, {0, 1}, {1, 1}, {1, 0}}},
        {{-1, 0, 0}, {{-hx, -hy, -hz}, {-hx, hy, -hz}, {-hx, hy, hz}, {-hx, -hy, hz}}, {{0, 0}, {0, 1}, {1, 1}, {1, 0}}},
    };
    for (int f = 0; f < 6; ++f) {
        uint16_t base = static_cast<uint16_t>(verts.size());
        for (int i = 0; i < 4; ++i) {
            const bool isTop = (f == 0);
            verts.push_back(Vertex{
                faces[f].c[i][0], faces[f].c[i][1], faces[f].c[i][2],
                faces[f].n[0], faces[f].n[1], faces[f].n[2],
                (topUvFull || !isTop) ? faces[f].uv[i][0] : 0.5f,
                (topUvFull || !isTop) ? faces[f].uv[i][1] : 0.5f});
        }
        const uint16_t tris[6] = {0, 1, 2, 0, 2, 3};
        if (f == 1 || f == 3 || f == 5) {
            const uint16_t rev[6] = {2, 1, 0, 3, 2, 0};
            for (uint16_t t : rev) idx.push_back(static_cast<uint16_t>(base + t));
        } else {
            for (uint16_t t : tris) idx.push_back(static_cast<uint16_t>(base + t));
        }
    }
}

void buildChipMesh(std::vector<Vertex>& verts, std::vector<uint16_t>& idx) {
    constexpr int kSeg = 24;
    constexpr float kR = 0.0195f, kH = 0.0033f;
    // Top disc (center + ring).
    uint16_t topCenter = static_cast<uint16_t>(verts.size());
    verts.push_back(Vertex{0, kH / 2, 0, 0, 1, 0, 0.5f, 0.5f});
    uint16_t topBase = static_cast<uint16_t>(verts.size());
    for (int i = 0; i < kSeg; ++i) {
        float a = 2.f * 3.14159265f * i / kSeg;
        float ca = std::cos(a), sa = std::sin(a);
        verts.push_back(Vertex{kR * ca, kH / 2, kR * sa, 0, 1, 0, 0.5f + ca * 0.5f, 0.5f + sa * 0.5f});
    }
    for (int i = 0; i < kSeg; ++i) {
        uint16_t a = static_cast<uint16_t>(topBase + i);
        uint16_t b = static_cast<uint16_t>(topBase + (i + 1) % kSeg);
        idx.push_back(topCenter); idx.push_back(b); idx.push_back(a);
    }
    // Bottom disc (reversed).
    uint16_t botCenter = static_cast<uint16_t>(verts.size());
    verts.push_back(Vertex{0, -kH / 2, 0, 0, -1, 0, 0.5f, 0.5f});
    uint16_t botBase = static_cast<uint16_t>(verts.size());
    for (int i = 0; i < kSeg; ++i) {
        float a = 2.f * 3.14159265f * i / kSeg;
        float ca = std::cos(a), sa = std::sin(a);
        verts.push_back(Vertex{kR * ca, -kH / 2, kR * sa, 0, -1, 0, 0.5f + ca * 0.5f, 0.5f + sa * 0.5f});
    }
    for (int i = 0; i < kSeg; ++i) {
        uint16_t a = static_cast<uint16_t>(botBase + i);
        uint16_t b = static_cast<uint16_t>(botBase + (i + 1) % kSeg);
        idx.push_back(botCenter); idx.push_back(a); idx.push_back(b);
    }
    // Side wall.
    uint16_t sideBase = static_cast<uint16_t>(verts.size());
    for (int i = 0; i <= kSeg; ++i) {
        float a = 2.f * 3.14159265f * (i % kSeg) / kSeg;
        float ca = std::cos(a), sa = std::sin(a);
        float u = static_cast<float>(i) / kSeg;
        verts.push_back(Vertex{kR * ca, kH / 2, kR * sa, ca, 0, sa, u, 1.f});
        verts.push_back(Vertex{kR * ca, -kH / 2, kR * sa, ca, 0, sa, u, 0.f});
    }
    for (int i = 0; i < kSeg; ++i) {
        uint16_t a = static_cast<uint16_t>(sideBase + i * 2);
        idx.push_back(a); idx.push_back(static_cast<uint16_t>(a + 2)); idx.push_back(static_cast<uint16_t>(a + 1));
        idx.push_back(static_cast<uint16_t>(a + 1)); idx.push_back(static_cast<uint16_t>(a + 2)); idx.push_back(static_cast<uint16_t>(a + 3));
    }
}

} // namespace

FilamentTableScene::~FilamentTableScene() { destroy(); }

bool FilamentTableScene::init(void* nativeWindow, const std::string& tier) {
    tier_ = tier;
#if defined(__ANDROID__)
    engine_ = Engine::create(Engine::Backend::VULKAN);
    if (!engine_) engine_ = Engine::create(Engine::Backend::OPENGL);
#else
    engine_ = Engine::create(Engine::Backend::METAL);
    if (!engine_) engine_ = Engine::create(Engine::Backend::OPENGL);
#endif
    if (!engine_) return false;

    swapChain_ = engine_->createSwapChain(nativeWindow);
    renderer_ = engine_->createRenderer();
    renderer_->setClearOptions(Renderer::ClearOptions{
        .clearColor = {0.02f, 0.02f, 0.03f, 1.f}, .clear = true});

    feltMaterial_ = Material::Builder().package(kFeltMat, kFeltMatSize).build(*engine_);
    railMaterial_ = Material::Builder().package(kRailMat, kRailMatSize).build(*engine_);
    cardMaterial_ = Material::Builder().package(kCardMat, kCardMatSize).build(*engine_);
    chipMaterial_ = Material::Builder().package(kChipMat, kChipMatSize).build(*engine_);
    if (!feltMaterial_ || !cardMaterial_ || !chipMaterial_) return false;

    buildMeshes();
    buildLightsAndCamera();

    view_ = engine_->createView();
    view_->setCamera(camera_);
    view_->setScene(scene_);
    view_->setViewport({0, 0, 1, 1});
    started_ = true;
    return true;
}

void FilamentTableScene::destroy() {
    if (!engine_) return;
    auto& rm = engine_->getRenderableManager();
    for (auto e : groupEntities_) {
        if (rm.hasComponent(e)) rm.destroy(e);
        utils::EntityManager::get().destroy(e);
    }
    groupEntities_.clear();
    for (auto* ib : groupBuffers_) engine_->destroy(ib);
    groupBuffers_.clear();
    for (auto* mi : groupMaterialInstances_) engine_->destroy(mi);
    groupMaterialInstances_.clear();
    auto destroyObj = [this](auto*& p) {
        if (p) { engine_->destroy(p); p = nullptr; }
    };
    destroyObj(view_);
    destroyObj(renderer_);
    destroyObj(feltVb_); destroyObj(feltIb_);
    destroyObj(railVb_); destroyObj(railIb_);
    destroyObj(cardVb_); destroyObj(cardIb_);
    destroyObj(chipVb_); destroyObj(chipIb_);
    destroyObj(deckVb_); destroyObj(deckIb_);
    destroyObj(feltMaterial_); destroyObj(railMaterial_);
    destroyObj(cardMaterial_); destroyObj(chipMaterial_);
    if (swapChain_) { engine_->destroy(swapChain_); swapChain_ = nullptr; }
    if (scene_) { engine_->destroy(scene_); scene_ = nullptr; }
    if (camera_) { engine_->destroyCameraComponent(cameraEntity_); camera_ = nullptr; }
    Engine::destroy(&engine_);
    engine_ = nullptr;
    started_ = false;
}

void FilamentTableScene::buildMeshes() {
    // Felt: ellipse disc.
    {
        std::vector<Vertex> verts;
        std::vector<uint16_t> idx;
        constexpr int kSeg = 64;
        verts.push_back(Vertex{0, 0, 0, 0, 1, 0, 0.5f, 0.5f});
        for (int i = 0; i < kSeg; ++i) {
            float a = 2.f * 3.14159265f * i / kSeg;
            float ca = std::cos(a), sa = std::sin(a);
            verts.push_back(Vertex{kFeltRx * ca, 0, kFeltRz * sa, 0, 1, 0, 0.5f + ca * 0.5f, 0.5f + sa * 0.5f});
        }
        for (int i = 0; i < kSeg; ++i) {
            uint16_t a = static_cast<uint16_t>(1 + i);
            uint16_t b = static_cast<uint16_t>(1 + (i + 1) % kSeg);
            idx.push_back(0); idx.push_back(b); idx.push_back(a);
        }
        feltVb_ = makeVertexBuffer(engine_, verts);
        feltIb_ = makeIndexBuffer(engine_, idx);
    }
    // Rail: flat ring from felt edge to felt+rail edge.
    {
        std::vector<Vertex> verts;
        std::vector<uint16_t> idx;
        constexpr int kSeg = 64;
        for (int i = 0; i <= kSeg; ++i) {
            float a = 2.f * 3.14159265f * (i % kSeg) / kSeg;
            float ca = std::cos(a), sa = std::sin(a);
            verts.push_back(Vertex{kFeltRx * ca, 0.012f, kFeltRz * sa, 0, 1, 0, ca * 0.5f + 0.5f, sa * 0.5f + 0.5f});
            verts.push_back(Vertex{(kFeltRx + kRailWidth) * ca, 0.012f, (kFeltRz + kRailWidth) * sa, 0, 1, 0, ca * 0.5f + 0.5f, sa * 0.5f + 0.5f});
        }
        for (int i = 0; i < kSeg; ++i) {
            uint16_t a = static_cast<uint16_t>(i * 2);
            idx.push_back(a); idx.push_back(static_cast<uint16_t>(a + 2)); idx.push_back(static_cast<uint16_t>(a + 1));
            idx.push_back(static_cast<uint16_t>(a + 1)); idx.push_back(static_cast<uint16_t>(a + 2)); idx.push_back(static_cast<uint16_t>(a + 3));
        }
        railVb_ = makeVertexBuffer(engine_, verts);
        railIb_ = makeIndexBuffer(engine_, idx);
    }
    // Card box 63x0.6x88mm, deck box (thicker), chip cylinder.
    {
        std::vector<Vertex> verts; std::vector<uint16_t> idx;
        buildBoxMesh(verts, idx, 0.063f, 0.0006f, 0.088f, true);
        cardVb_ = makeVertexBuffer(engine_, verts);
        cardIb_ = makeIndexBuffer(engine_, idx);
    }
    {
        std::vector<Vertex> verts; std::vector<uint16_t> idx;
        buildBoxMesh(verts, idx, 0.063f, 0.02f, 0.088f, true);
        deckVb_ = makeVertexBuffer(engine_, verts);
        deckIb_ = makeIndexBuffer(engine_, idx);
    }
    {
        std::vector<Vertex> verts; std::vector<uint16_t> idx;
        buildChipMesh(verts, idx);
        chipVb_ = makeVertexBuffer(engine_, verts);
        chipIb_ = makeIndexBuffer(engine_, idx);
    }
}

void FilamentTableScene::buildLightsAndCamera() {
    scene_ = engine_->createScene();

    auto addLight = [this](math::float3 dir, float intensity, math::float3 color) {
        utils::Entity e = utils::EntityManager::get().create();
        LightManager::Builder(LightManager::Type::DIRECTIONAL)
            .color(LinearColor{color.x, color.y, color.z})
            .intensity(intensity)
            .direction(dir)
            .build(*engine_, e);
        scene_->addEntity(e);
        return e;
    };
    // Physical (lux) intensities: feature-level 1 engines have no
    // legacy unitless mode, so small values render black.
    addLight(math::float3{-0.45f, -1.f, -0.35f}, 100000.f, math::float3{1.f, 0.95f, 0.85f});
    addLight(math::float3{0.6f, -0.8f, 0.45f}, 30000.f, math::float3{0.8f, 0.88f, 1.f});

    cameraEntity_ = utils::EntityManager::get().create();
    camera_ = engine_->createCamera(cameraEntity_);
    camera_->setProjection(42.0, 1.0, 0.05, 12.0, Camera::Fov::VERTICAL);
    camera_->lookAt(math::float3{0.f, kTableHeight + 0.85f, 1.95f},
                    math::float3{0.f, kTableHeight, -0.12f});
}

void FilamentTableScene::resize(float widthPoints, float heightPoints, float scale) {
    if (!view_) return;
    uint32_t w = std::max(1u, static_cast<uint32_t>(widthPoints * scale));
    uint32_t h = std::max(1u, static_cast<uint32_t>(heightPoints * scale));
    view_->setViewport({0, 0, w, h});
    float aspect = static_cast<float>(w) / static_cast<float>(h);
    // Keep a constant horizontal field of view (~64 deg) so the full table
    // width stays framed in portrait; vertical fov follows from aspect.
    const double hfov = 64.0 * 3.14159265 / 180.0;
    double vfov = 2.0 * std::atan(std::tan(hfov / 2.0) / aspect);
    double vfovDeg = vfov * 180.0 / 3.14159265;
    vfovDeg = std::max(42.0, std::min(85.0, vfovDeg));
    camera_->setProjection(vfovDeg, aspect, 0.05, 12.0, Camera::Fov::VERTICAL);
}

MaterialInstance* FilamentTableScene::materialFor(PrimKind kind, const DrawInstance& draw) {
    Material* mat = (kind == PrimKind::Felt) ? feltMaterial_
                  : (kind == PrimKind::Rail) ? railMaterial_
                  : (kind == PrimKind::Card || kind == PrimKind::Deck) ? cardMaterial_
                  : chipMaterial_;
    if (!mat) return nullptr;
    MaterialInstance* mi = mat->createInstance();
    auto col = srgbToLinear(draw.color);
    if (kind == PrimKind::Card || kind == PrimKind::Deck) {
        mi->setParameter("baseColor", math::float4{1.f, 1.f, 1.f, 1.f});
        mi->setParameter("backColor", col);
        mi->setParameter("faceUp", draw.faceUp ? 1.f : 0.f);
        mi->setParameter("highlight", draw.highlighted ? 1.f : 0.f);
        mi->setParameter("roughness", 0.42f);
    } else if (kind == PrimKind::Chip) {
        mi->setParameter("baseColor", col);
        mi->setParameter("roughness", 0.35f);
    } else if (kind == PrimKind::Rail) {
        mi->setParameter("baseColor", col);
        mi->setParameter("roughness", 0.5f);
    } else {
        if (kind == PrimKind::Felt && hasFeltOverride_) col = srgbToLinear(feltOverride_);
        mi->setParameter("baseColor", col);
        mi->setParameter("roughness", 0.92f);
        mi->setParameter("fiberScale", 6.f);
    }
    return mi;
}

void FilamentTableScene::setSceneJson(const std::string& json) {
    Json root = parseJson(json);
    const Json* drawsJson = root.find("draws");
    draws_.clear();
    if (!drawsJson || drawsJson->type != Json::Type::Array) return;
    draws_.reserve(drawsJson->items.size());
    for (const Json& item : drawsJson->items) {
        DrawInstance d;
        d.kind = kindFromString(item.find("kind") ? item.find("kind")->string() : "");
        if (const Json* pos = item.find("position"); pos && pos->type == Json::Type::Array && pos->items.size() >= 3) {
            d.position = {static_cast<float>(pos->items[0].num()), static_cast<float>(pos->items[1].num()), static_cast<float>(pos->items[2].num())};
        }
        d.rotY = static_cast<float>(item.find("rotY") ? item.find("rotY")->num() : 0);
        d.rotX = static_cast<float>(item.find("rotX") ? item.find("rotX")->num() : 0);
        d.scale = static_cast<float>(item.find("scale") ? item.find("scale")->num(1) : 1);
        d.color = static_cast<uint32_t>(item.find("color") ? item.find("color")->num(0xffffffffu) : 0xffffffffu);
        d.opacity = static_cast<float>(item.find("opacity") ? item.find("opacity")->num(1) : 1);
        d.group = item.find("group") ? item.find("group")->string() : "";
        d.faceUp = item.find("faceUp") ? item.find("faceUp")->booleanValue() : false;
        d.highlighted = item.find("highlighted") ? item.find("highlighted")->booleanValue() : false;
        d.chipDenom = static_cast<int>(item.find("chipDenom") ? item.find("chipDenom")->num(0) : 0);
        if (const Json* card = item.find("card"); card && card->type == Json::Type::Object) {
            std::string rank = card->find("rank") ? card->find("rank")->string() : "?";
            std::string suit = card->find("suit") ? card->find("suit")->string() : "?";
            d.rank = rank.empty() ? '?' : rank[0];
            d.suit = suit.empty() ? '?' : suit[0];
        }
        draws_.push_back(std::move(d));
    }
    // Merge static draws (felt, rail, seat markers) from the scene description:
    // the TS animator reports them separately from the dynamic draw list.
    if (const Json* desc = root.find("description"); desc) {
        if (const Json* statics = desc->find("staticDraws"); statics && statics->type == Json::Type::Array) {
            std::vector<DrawInstance> merged;
            merged.reserve(statics->items.size() + draws_.size());
            for (const Json& item : statics->items) {
                DrawInstance d;
                d.kind = kindFromString(item.find("kind") ? item.find("kind")->string() : "");
                if (const Json* pos = item.find("position"); pos && pos->type == Json::Type::Array && pos->items.size() >= 3) {
                    d.position = {static_cast<float>(pos->items[0].num()), static_cast<float>(pos->items[1].num()), static_cast<float>(pos->items[2].num())};
                }
                d.rotY = static_cast<float>(item.find("rotY") ? item.find("rotY")->num() : 0);
                d.rotX = static_cast<float>(item.find("rotX") ? item.find("rotX")->num() : 0);
                d.scale = static_cast<float>(item.find("scale") ? item.find("scale")->num(1) : 1);
                d.color = static_cast<uint32_t>(item.find("color") ? item.find("color")->num(0xffffffffu) : 0xffffffffu);
                d.opacity = static_cast<float>(item.find("opacity") ? item.find("opacity")->num(1) : 1);
                d.group = item.find("group") ? item.find("group")->string() : "";
                d.faceUp = item.find("faceUp") ? item.find("faceUp")->booleanValue() : false;
                d.highlighted = item.find("highlighted") ? item.find("highlighted")->booleanValue() : false;
                merged.push_back(std::move(d));
            }
            for (auto& d : draws_) merged.push_back(std::move(d));
            draws_ = std::move(merged);
        }
    }
    animated_ = draws_;
    tweens_.clear();
    rebuildRenderables();
}

void FilamentTableScene::rebuildRenderables() {
    if (!engine_ || !scene_) return;
    auto& rm = engine_->getRenderableManager();
    for (auto e : groupEntities_) {
        if (rm.hasComponent(e)) rm.destroy(e);
        utils::EntityManager::get().destroy(e);
    }
    groupEntities_.clear();
    for (auto* ib : groupBuffers_) engine_->destroy(ib);
    groupBuffers_.clear();
    for (auto* mi : groupMaterialInstances_) engine_->destroy(mi);
    groupMaterialInstances_.clear();

    // Group draws by (group, kind): one instanced Renderable per group.
    std::map<std::string, std::vector<size_t>> groups;
    for (size_t i = 0; i < animated_.size(); ++i) {
        const DrawInstance& d = animated_[i];
        if (d.kind == PrimKind::Particle || d.kind == PrimKind::Unknown) continue;
        std::string key = d.group + "|" + std::to_string(static_cast<int>(d.kind));
        groups[key].push_back(i);
    }

    int triangles = 0;
    for (const auto& [key, indices] : groups) {
        const DrawInstance& first = animated_[indices.front()];
        VertexBuffer* vb = nullptr;
        IndexBuffer* ib = nullptr;
        size_t triCount = 0;
        switch (first.kind) {
            case PrimKind::Felt: vb = feltVb_; ib = feltIb_; triCount = 64; break;
            case PrimKind::Rail: vb = railVb_; ib = railIb_; triCount = 128; break;
            case PrimKind::Card: vb = cardVb_; ib = cardIb_; triCount = 12; break;
            case PrimKind::Chip: vb = chipVb_; ib = chipIb_; triCount = 96; break;
            case PrimKind::Deck: vb = deckVb_; ib = deckIb_; triCount = 12; break;
            default: continue;
        }
        if (!vb || !ib) continue;

        utils::Entity entity = utils::EntityManager::get().create();
        MaterialInstance* mi = materialFor(first.kind, first);
        if (!mi) continue;
        // InstanceBuffer: one GPU transform upload per group per frame during tweens.
        std::vector<math::mat4f> matrices;
        matrices.reserve(indices.size());
        for (size_t idx : indices) {
            const DrawInstance& d = animated_[idx];
            matrices.push_back(compose(d.position[0], d.position[1], d.position[2], d.rotY, d.rotX, d.scale));
        }
        InstanceBuffer* instanceBuffer = InstanceBuffer::Builder(indices.size())
            .localTransforms(matrices.data())
            .build(*engine_);
        auto buildResult = RenderableManager::Builder(1)
            .boundingBox({{first.position[0] - 2.f, first.position[1] - 0.2f, first.position[2] - 2.f},
                          {first.position[0] + 2.f, first.position[1] + 1.f, first.position[2] + 2.f}})
            .geometry(0, RenderableManager::PrimitiveType::TRIANGLES, vb, ib, 0,
                      static_cast<uint32_t>(triCount * 3))
            .instances(indices.size(), instanceBuffer)
            .geometryType(RenderableManager::Builder::GeometryType::DYNAMIC)
            .material(0, mi)
            .build(*engine_, entity);
        bool built = buildResult == RenderableManager::Builder::Success;
        if (built) {
            scene_->addEntity(entity);
            groupEntities_.push_back(entity);
            groupBuffers_.push_back(instanceBuffer);
            groupMaterialInstances_.push_back(mi);
            triangles += static_cast<int>(triCount * indices.size());
        } else {
            engine_->destroy(instanceBuffer);
            utils::EntityManager::get().destroy(entity);
        }
    }
    stats_.drawCalls = static_cast<int>(groupEntities_.size());
    stats_.instances = static_cast<int>(animated_.size());
    stats_.triangles = triangles;
    stats_.tier = tier_;
}

void FilamentTableScene::playProgramJson(const std::string& json) {
    Json root = parseJson(json);
    std::string kind = root.find("kind") ? root.find("kind")->string() : "";
    uint64_t now = lastFrameNs_ > 0 ? lastFrameNs_
        : static_cast<uint64_t>(std::chrono::duration_cast<std::chrono::nanoseconds>(
              std::chrono::steady_clock::now().time_since_epoch()).count());
    tweens_.clear();

    auto addTween = [&](size_t drawIndex, std::array<float, 3> to, float toRotX, float toScale,
                        uint64_t delayNs, uint64_t durNs, float arc, int ease) {
        const DrawInstance& d = animated_[drawIndex];
        tweens_.push_back(AnimTween{drawIndex, d.position, to, d.rotX, toRotX, d.scale, toScale,
                                 arc, now + delayNs, durNs, ease});
    };

    if (kind == "deal") {
        size_t order = 0;
        for (size_t i = 0; i < animated_.size(); ++i) {
            const DrawInstance& d = animated_[i];
            if (d.kind != PrimKind::Card) continue;
            auto target = d.position;
            float targetRotX = d.faceUp ? 0.f : d.rotX;
            float targetScale = d.scale;
            animated_[i].position = kDeckPos;
            animated_[i].rotX = d.faceUp ? 3.14159265f : d.rotX;
            addTween(i, target, targetRotX, targetScale,
                     static_cast<uint64_t>(order * 0.09e9), static_cast<uint64_t>(0.42e9), 0.13f, 0);
            ++order;
        }
    } else if (kind == "bet") {
        for (size_t i = 0; i < animated_.size(); ++i) {
            if (animated_[i].kind == PrimKind::Chip && animated_[i].group == "chips-bets") {
                auto to = animated_[i].position;
                to[0] = kPotPos[0] + (to[0] - kPotPos[0]) * 0.3f;
                to[2] = kPotPos[2] + (to[2] - kPotPos[2]) * 0.3f;
                addTween(i, to, animated_[i].rotX, animated_[i].scale, 0,
                         static_cast<uint64_t>(0.45e9), 0.07f, 1);
            }
        }
    } else if (kind == "reveal") {
        size_t order = 0;
        for (size_t i = 0; i < animated_.size(); ++i) {
            const DrawInstance& d = animated_[i];
            if (d.kind != PrimKind::Card || !d.faceUp) continue;
            auto target = d.position;
            float targetScale = d.scale;
            animated_[i].rotX = 3.14159265f;
            animated_[i].position = {target[0], target[1] + 0.09f, target[2] - 0.05f};
            addTween(i, target, 0.f, targetScale, static_cast<uint64_t>(order * 0.12e9),
                     static_cast<uint64_t>(0.38e9), 0.05f, 2);
            ++order;
        }
    } else if (kind == "showdown") {
        for (size_t i = 0; i < animated_.size(); ++i) {
            const DrawInstance& d = animated_[i];
            if (d.kind == PrimKind::Card && !d.faceUp) {
                addTween(i, d.position, d.rotX, d.scale * 1.08f, 0,
                         static_cast<uint64_t>(0.5e9), 0.f, 2);
            }
        }
    } else if (kind == "collect") {
        for (size_t i = 0; i < animated_.size(); ++i) {
            const DrawInstance& d = animated_[i];
            if (d.kind == PrimKind::Chip && d.group == "chips-pot") {
                auto to = d.position;
                to[0] = kHeroCollectPos[0] + (to[0] - kHeroCollectPos[0]) * 0.25f;
                to[2] = kHeroCollectPos[2] + (to[2] - kHeroCollectPos[2]) * 0.25f;
                addTween(i, to, d.rotX, d.scale, 0, static_cast<uint64_t>(0.6e9), 0.09f, 1);
            }
        }
    }
    // Re-apply starting transforms immediately.
    rebuildRenderables();
}

void FilamentTableScene::updateTweens(uint64_t nowNs) {
    if (tweens_.empty()) return;
    bool anyActive = false;
    for (auto& tw : tweens_) {
        float t = clamp01(static_cast<float>(nowNs - tw.startNs) / static_cast<float>(tw.durationNs));
        float e = (tw.ease == 1) ? easeInOutCubic(t) : easeOutCubic(t);
        DrawInstance& d = animated_[tw.drawIndex];
        d.position[0] = tw.fromPos[0] + (tw.toPos[0] - tw.fromPos[0]) * e;
        d.position[2] = tw.fromPos[2] + (tw.toPos[2] - tw.fromPos[2]) * e;
        float y = tw.fromPos[1] + (tw.toPos[1] - tw.fromPos[1]) * e;
        if (tw.arc > 0.f) y += tw.arc * 4.f * e * (1.f - e);
        d.position[1] = y;
        d.rotX = tw.fromRotX + (tw.toRotX - tw.fromRotX) * e;
        float s = tw.fromScale + (tw.toScale - tw.fromScale) * e;
        if (tw.ease == 2 && t > 0 && t < 1) s *= 1.f + 0.12f * std::sin(t * 3.14159265f);
        d.scale = s;
        if (t < 1.f) anyActive = true;
    }
    if (anyActive) rebuildRenderablesTransformsOnly();
}

void FilamentTableScene::rebuildRenderablesTransformsOnly() {
    // Fast path during tweens: rewrite InstanceBuffer transforms in place;
    // no entity or renderable churn per frame.
    std::map<std::string, std::vector<size_t>> groups;
    for (size_t i = 0; i < animated_.size(); ++i) {
        const DrawInstance& d = animated_[i];
        if (d.kind == PrimKind::Particle || d.kind == PrimKind::Unknown) continue;
        groups[d.group + "|" + std::to_string(static_cast<int>(d.kind))].push_back(i);
    }
    std::vector<math::mat4f> matrices;
    size_t slot = 0;
    for (auto* ib : groupBuffers_) {
        auto it = groups.begin();
        std::advance(it, static_cast<long>(slot));
        if (it == groups.end()) break;
        const auto& indices = it->second;
        matrices.clear();
        matrices.reserve(indices.size());
        for (size_t idx : indices) {
            const DrawInstance& d = animated_[idx];
            matrices.push_back(compose(d.position[0], d.position[1], d.position[2], d.rotY, d.rotX, d.scale));
        }
        ib->setLocalTransforms(matrices.data(), matrices.size());
        ++slot;
    }
}

void FilamentTableScene::setFeltColor(uint32_t rgba) {
    hasFeltOverride_ = true;
    feltOverride_ = rgba;
    if (engine_ && scene_) rebuildRenderables();
}

float FilamentTableScene::renderFrame(uint64_t nowNs) {
    if (!started_ || !renderer_) return 0.f;
    auto t0 = std::chrono::steady_clock::now();
    updateTweens(nowNs);
    if (renderer_->beginFrame(swapChain_)) {
        renderer_->render(view_);
        renderer_->endFrame();
    }
    auto t1 = std::chrono::steady_clock::now();
    float ms = static_cast<float>(std::chrono::duration_cast<std::chrono::nanoseconds>(t1 - t0).count()) / 1e6f;
    stats_.frameTimeMs = ms;
    lastFrameNs_ = nowNs;
    return ms;
}

} // namespace nitrofilament
