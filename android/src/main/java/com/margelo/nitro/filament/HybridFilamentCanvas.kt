package com.margelo.nitro.filament

import com.margelo.nitro.renderer.AndroidHost
import com.margelo.nitro.renderer.NativeView
import com.margelo.nitro.renderer.ViewOperations
import com.margelo.nitro.renderer.ViewState

/**
 * Android HybridView implementation.
 *
 * The Nitrogen-generated `HybridFilamentCanvasSpec` base class is produced at
 * `nitro-ui prepare` time from src/FilamentCanvas.nitro.ts. The scene renders
 * on a dedicated thread into the SurfaceView; state crosses as one JSON
 * document per change (see filament_bridge).
 */
class HybridFilamentCanvas
private constructor(
  override val nativeState: ViewState,
) : HybridFilamentCanvasSpec(), NativeView, ViewOperations by nativeState {
  private val canvas: FilamentCanvasView
    get() = nativeState.view as FilamentCanvasView

  override var quality: String = "high"
    set(value) {
      field = value
      canvas.setQuality(value)
    }

  override var feltColor: Double = 0.0
    set(value) {
      field = value
      canvas.setFeltColor(value)
    }

  override fun setSceneJson(json: String) = canvas.setSceneJson(json)

  override fun playProgramJson(json: String) = canvas.playProgramJson(json)

  override fun start() = canvas.startLoop()

  override fun stop() = canvas.stopLoop()

  override fun resize(width: Double, height: Double, scale: Double) =
    canvas.resizeSurface(width.toFloat(), height.toFloat(), scale.toFloat())

  override fun getStatsJson(): String = canvas.statsJson()

  init {
    nativeState.bind(this)
  }

  companion object : HybridFilamentCanvasSpec.Companion {
    override fun constructor(): HybridFilamentCanvas {
      val view = FilamentCanvasView(AndroidHost.context)
      return HybridFilamentCanvas(ViewState(view))
    }
  }
}
