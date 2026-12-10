package com.margelo.nitro.filament

import android.view.Choreographer

/**
 * Frame-paced render loop driven by Choreographer.
 *
 * Filament's JobSystem requires every thread that calls engine APIs to be
 * "adopted"; only the main thread is adopted automatically (at Engine
 * creation). Rendering on a dedicated thread therefore aborts with
 * `PreconditionPanic: This thread has not been adopted` (getState) inside
 * the first `render()`. The official Filament Android samples render on
 * the UI thread for exactly this reason, so frames are driven from here:
 * JS never enters the loop, and vsync pacing comes from Choreographer.
 */
internal class RenderLoop {
  private var running = false
  private var frame: ((Long) -> Float)? = null

  private val callback = object : Choreographer.FrameCallback {
    override fun doFrame(frameTimeNanos: Long) {
      if (!running) return
      frame?.invoke(frameTimeNanos)
      if (running) Choreographer.getInstance().postFrameCallback(this)
    }
  }

  fun start(onFrame: (Long) -> Float) {
    if (running) return
    running = true
    frame = onFrame
    Choreographer.getInstance().postFrameCallback(callback)
  }

  fun stop() {
    running = false
    frame = null
    Choreographer.getInstance().removeFrameCallback(callback)
  }
}
