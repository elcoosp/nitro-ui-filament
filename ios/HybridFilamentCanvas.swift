// HybridFilamentCanvas.swift — Nitro HybridView spec implementation (iOS).
// Generated base class `HybridFilamentCanvasSpec` comes from Nitrogen
// (src/FilamentCanvas.nitro.ts) during `nitro-ui prepare`.
internal import NitroModules
internal import NitroUIRenderer
internal import UIKit

final class HybridFilamentCanvas: HybridFilamentCanvasSpec {
  typealias AllowedChildrenType = Never

  let view: FilamentCanvasView
  let layoutNode = LayoutNode()
  var parentReference: (any HybridViewSpec)?
  var gestureRecognizers: [any HybridGestureRecognizerSpec] = []

  override init() throws {
    view = FilamentCanvasView(frame: .zero)
    try super.init()
  }

  var quality = "high" {
    didSet {
      view.setQuality(quality)
    }
  }

  var feltColor = 0.0 {
    didSet {
      view.setFeltColor(feltColor)
    }
  }

  func setSceneJson(json: String) throws {
    view.setSceneJson(json)
  }

  func playProgramJson(json: String) throws {
    view.playProgramJson(json)
  }

  func start() throws {
    view.start()
  }

  func stop() throws {
    view.stop()
  }

  func resize(width: Double, height: Double, scale: Double) throws {
    view.resize(width: width, height: height, scale: scale)
  }

  func getStatsJson() throws -> String {
    return view.statsJson()
  }
}
