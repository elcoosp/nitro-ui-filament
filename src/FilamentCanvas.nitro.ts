import { Android, iOS } from 'nitro-core'
import type { View } from 'nitro-ui-renderer/hybrids'

export * from '#nitro/FilamentCanvas'

/**
 * Native Filament canvas view.
 *
 * The Swift/Kotlin implementations host a Google Filament engine
 * (Metal on iOS, Vulkan/OpenGL on Android) rendering the instanced draw
 * list produced by the TypeScript scene animator. Scene updates cross the
 * bridge as one JSON document per state change (not per frame); per-frame
 * animation (deal/bet/reveal/showdown/collect) runs natively from the
 * animation program embedded in that document, so the JS thread is never
 * in the render loop.
 */
@iOS({
  language: 'swift',
  implementation: { className: 'HybridFilamentCanvas' },
})
@Android({
  language: 'kotlin',
  implementation: { className: 'HybridFilamentCanvas' },
})
export declare class FilamentCanvas extends View {
  public constructor()

  /** Quality tier name: 'ultra' | 'high' | 'medium' | 'low'. */
  quality: string
  /** Felt color as unsigned 32-bit 0xRRGGBBAA. */
  feltColor: number

  /** Replace the scene: JSON of { description, draws, time } from PokerSceneAnimator.toJSON(). */
  setSceneJson(json: string): void
  /** Play an animation program: JSON of { kind: 'deal'|'bet'|'reveal'|'showdown'|'collect', ... }. */
  playProgramJson(json: string): void
  /** Start the render loop (display link / choreographer). */
  start(): void
  /** Stop the render loop; releases the frame callback but keeps the engine. */
  stop(): void
  /** Resize the surface in points + display scale. */
  resize(width: number, height: number, scale: number): void
  /** Latest frame stats as JSON: { frameTimeMs, drawCalls, instances, triangles, tier }. */
  getStatsJson(): string
}
