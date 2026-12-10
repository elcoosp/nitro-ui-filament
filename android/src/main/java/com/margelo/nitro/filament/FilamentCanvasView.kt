package com.margelo.nitro.filament

import android.content.Context
import android.view.SurfaceHolder
import android.view.SurfaceView

/**
 * Android host view for the NitroUI Filament module.
 *
 * Owns the native `FilamentSceneHandle` (see filament_bridge) and drives it
 * from the Surface lifecycle. Frames render via Choreographer on the UI thread (Filament
 * JobSystem adoption requires it); the JS thread is never in the loop.
 */
class FilamentCanvasView(context: Context) : SurfaceView(context), SurfaceHolder.Callback2 {
  private external fun nativeSceneCreate(nativeWindow: Any, tier: String): Long
  private external fun nativeSceneDestroy(handle: Long)
  private external fun nativeSceneResize(handle: Long, w: Float, h: Float, scale: Float)
  private external fun nativeSceneSetJson(handle: Long, json: String)
  private external fun nativeScenePlayProgram(handle: Long, json: String)
  private external fun nativeSceneSetQuality(handle: Long, tier: String)
  private external fun nativeSceneSetFeltColor(handle: Long, rgba: Long)
  private external fun nativeSceneRenderFrame(handle: Long, nowNs: Long): Float
  private external fun nativeSceneStatsJson(handle: Long): String

  private var handle: Long = 0L
  private var tier: String = "high"
  private var pendingJson: String? = null
  private var started = false
  private val renderLoop = RenderLoop()

  init {
    // The Filament surface must sit above the window background.
    setZOrderOnTop(true)
    holder.addCallback(this)
  }

  fun setQuality(quality: String) {
    tier = quality
    if (handle != 0L) nativeSceneSetQuality(handle, quality)
  }

  fun setFeltColor(rgba: Double) {
    if (handle != 0L) nativeSceneSetFeltColor(handle, rgba.toLong())
  }

  fun setSceneJson(json: String) {
    if (handle != 0L) nativeSceneSetJson(handle, json) else pendingJson = json
  }

  fun playProgramJson(json: String) {
    if (handle != 0L) nativeScenePlayProgram(handle, json)
  }

  fun startLoop() {
    started = true
    if (handle != 0L) renderLoop.start { nowNs -> nativeSceneRenderFrame(handle, nowNs) }
  }

  fun stopLoop() {
    started = false
    renderLoop.stop()
  }

  fun resizeSurface(w: Float, h: Float, scale: Float) {
    // Native resize expects points * scale = physical pixels. SurfaceHolder
    // sizes are already pixels; the Hybrid resize may deliver dp. Normalize
    // through the view's measured pixel size when available so the Filament
    // viewport never exceeds the swapchain (an oversized viewport projects
    // the image center outside the surface and renders black).
    if (handle == 0L) return
    if (width > 0 && height > 0) {
      nativeSceneResize(handle, width.toFloat(), height.toFloat(), 1f)
    } else {
      nativeSceneResize(handle, w, h, scale)
    }
  }

  fun statsJson(): String = if (handle != 0L) nativeSceneStatsJson(handle) else "{}"

  override fun surfaceCreated(holder: SurfaceHolder) {
    handle = nativeSceneCreate(holder.surface, tier)
    pendingJson?.let { nativeSceneSetJson(handle, it); pendingJson = null }
    resizeSurface(width.toFloat(), height.toFloat(), resources.displayMetrics.density)
    if (started) renderLoop.start { nowNs -> nativeSceneRenderFrame(handle, nowNs) }
  }

  override fun surfaceChanged(holder: SurfaceHolder, format: Int, width: Int, height: Int) {
    resizeSurface(width.toFloat(), height.toFloat(), resources.displayMetrics.density)
  }

  override fun surfaceDestroyed(holder: SurfaceHolder) {
    renderLoop.stop()
    if (handle != 0L) { nativeSceneDestroy(handle); handle = 0L }
  }

  override fun surfaceRedrawNeeded(holder: SurfaceHolder) {}
}
