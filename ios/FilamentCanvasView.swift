// FilamentCanvasView.swift — iOS host view for the NitroUI Filament module.
//
// The Nitrogem-generated `HybridFilamentCanvas` (spec `FilamentCanvas.nitro.ts`)
// instantiates this view and forwards `setSceneJson` / `playProgramJson` /
// `start` / `stop` / `resize` to it. The C++ `FilamentTableScene` renders into
// the view's CAMetalLayer on a CADisplayLink; no JS work happens per frame.
internal import NitroFilamentEngine
internal import QuartzCore
internal import UIKit

@objc public final class FilamentCanvasView: UIView {
  private var scene: OpaquePointer?
  private var displayLink: CADisplayLink?
  private var tier: String = "high"

  override public class var layerClass: AnyClass { CAMetalLayer.self }

  override public init(frame: CGRect) {
    super.init(frame: frame)
    backgroundColor = .black
    isOpaque = true
    contentScaleFactor = UIScreen.main.scale
  }

  @available(*, unavailable)
  required init?(coder: NSCoder) { fatalError("init(coder:) is not supported") }

  deinit { destroyScene() }

  @objc public func setFeltColor(_ rgba: Double) {
    guard let scene else { return }
    filament_scene_set_felt_color(scene, UInt32(rgba))
  }

  @objc public func setQuality(_ quality: String) {
    tier = quality
    if let scene { filament_scene_set_quality(scene, quality) }
  }

  @objc public func setSceneJson(_ json: String) {
    ensureScene()
    guard let scene else { return }
    json.withCString { filament_scene_set_json(scene, $0) }
  }

  @objc public func playProgramJson(_ json: String) {
    guard let scene else { return }
    json.withCString { filament_scene_play_program(scene, $0) }
  }

  @objc public func start() {
    ensureScene()
    guard displayLink == nil else { return }
    let link = CADisplayLink(target: self, selector: #selector(tick(_:)))
    link.preferredFrameRateRange = CAFrameRateRange(minimum: 30, maximum: 120, preferred: 60)
    link.add(to: .main, forMode: .common)
    displayLink = link
  }

  @objc public func stop() {
    displayLink?.invalidate()
    displayLink = nil
  }

  @objc public func resize(width: Double, height: Double, scale: Double) {
    guard let scene else { return }
    filament_scene_resize(scene, Float(width), Float(height), Float(scale))
    if let metalLayer = layer as? CAMetalLayer {
      metalLayer.contentsScale = CGFloat(scale)
    }
  }

  @objc public func statsJson() -> String {
    guard let scene else { return "{}" }
    var buffer = [CChar](repeating: 0, count: 512)
    let wrote = filament_scene_stats_json(scene, &buffer, Int32(buffer.count))
    return wrote > 0 ? String(cString: buffer) : "{}"
  }

  override public func layoutSubviews() {
    super.layoutSubviews()
    if scene != nil {
      let bounds = bounds
      resize(width: Double(bounds.width), height: Double(bounds.height), scale: Double(contentScaleFactor))
    }
  }

  @objc private func tick(_ link: CADisplayLink) {
    guard let scene else { return }
    let nowNs = UInt64(Date().timeIntervalSince1970 * 1_000_000_000)
    _ = filament_scene_render_frame(scene, nowNs)
  }

  private func ensureScene() {
    guard scene == nil, let metalLayer = layer as? CAMetalLayer else { return }
    metalLayer.contentsScale = contentScaleFactor
    metalLayer.pixelFormat = .bgra8Unorm
    metalLayer.framebufferOnly = true
    let handle = tier.withCString { tierCString in
      filament_scene_create(Unmanaged.passUnretained(metalLayer).toOpaque(), tierCString)
    }
    scene = handle
    let bounds = bounds
    resize(width: Double(bounds.width), height: Double(bounds.height), scale: Double(contentScaleFactor))
  }

  private func destroyScene() {
    stop()
    if let scene {
      filament_scene_destroy(scene)
      self.scene = nil
    }
  }
}
