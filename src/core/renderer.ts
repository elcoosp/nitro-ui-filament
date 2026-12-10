import type { PokerSceneAnimator } from './scene';
import type { DrawCommand, FrameStats, QualityPreset, QualityTier } from './types';
import { QUALITY_ORDER, QUALITY_PRESETS, TRIANGLES_PER_INSTANCE } from './types';

/**
 * Frame profiler: fixed ring buffer, no allocation after construction.
 * p95 uses a sorted copy only when queried (not in the hot loop).
 */
export class FrameProfiler {
  private ring: Float32Array;
  private head = 0;
  private count = 0;
  /** Sum of all samples ever pushed (for lifetime mean). */
  totalMs = 0;
  frames = 0;

  constructor(capacity = 240) {
    this.ring = new Float32Array(capacity);
  }

  push(ms: number): void {
    if (!Number.isFinite(ms) || ms < 0) return;
    this.ring[this.head] = ms;
    this.head = (this.head + 1) % this.ring.length;
    if (this.count < this.ring.length) this.count++;
    this.totalMs += ms;
    this.frames++;
  }

  get sampleCount(): number {
    return this.count;
  }

  mean(): number {
    if (this.count === 0) return 0;
    let sum = 0;
    for (let i = 0; i < this.count; i++) sum += this.ring[i]!;
    return sum / this.count;
  }

  percentile(p: number): number {
    if (this.count === 0) return 0;
    const sorted = Array.from(this.ring.subarray(0, this.count)).sort((a, b) => a - b);
    const idx = Math.min(sorted.length - 1, Math.max(0, Math.floor((p / 100) * sorted.length)));
    return sorted[idx]!;
  }

  p95(): number {
    return this.percentile(95);
  }

  /** Frames above 16.7ms (missed 60fps) within the current window. */
  droppedFrames(): number {
    let n = 0;
    for (let i = 0; i < this.count; i++) if (this.ring[i]! > 16.7) n++;
    return n;
  }

  reset(): void {
    this.head = 0;
    this.count = 0;
    this.totalMs = 0;
    this.frames = 0;
  }
}

export interface Renderer {
  readonly kind: 'native' | 'fallback';
  /** Advance simulation + produce a frame. Returns measured stats. */
  renderFrame(deltaSeconds: number): FrameStats;
  resize(widthPoints: number, heightPoints: number, scale: number): void;
  setQuality(tier: QualityTier): void;
  readonly quality: QualityPreset;
  readonly profiler: FrameProfiler;
  dispose(): void;
}

export interface FallbackRendererOptions {
  initialTier?: QualityTier;
  /** Enable automatic quality degradation when p95 exceeds the tier budget. Default true. */
  autoDegrade?: boolean;
  onTierChanged?: (tier: QualityTier, reason: 'auto' | 'manual') => void;
}

/**
 * Deterministic TypeScript renderer: advances the fixed-step timeline,
 * builds the pooled instanced draw list and reports frame stats.
 * Used wherever the native Filament binary is unavailable (CI, web, tests)
 * and as the reference implementation the native renderer mirrors.
 */
export class FallbackRenderer implements Renderer {
  readonly kind = 'fallback' as const;
  readonly profiler = new FrameProfiler();
  private animator: PokerSceneAnimator;
  private tier: QualityTier;
  private autoDegrade: boolean;
  private onTierChanged?: FallbackRendererOptions['onTierChanged'];
  private slowStreak = 0;
  private disposed = false;
  lastDraws: DrawCommand[] = [];
  private width = 0;
  private height = 0;
  private scale = 1;

  constructor(animator: PokerSceneAnimator, options: FallbackRendererOptions = {}) {
    this.animator = animator;
    this.tier = options.initialTier ?? 'high';
    this.autoDegrade = options.autoDegrade ?? true;
    this.onTierChanged = options.onTierChanged;
  }

  get quality(): QualityPreset {
    return QUALITY_PRESETS[this.tier];
  }

  setQuality(tier: QualityTier): void {
    if (tier === this.tier) return;
    this.tier = tier;
    this.slowStreak = 0;
    this.onTierChanged?.(tier, 'manual');
  }

  resize(widthPoints: number, heightPoints: number, scale: number): void {
    this.width = widthPoints;
    this.height = heightPoints;
    this.scale = Math.max(1, Math.min(scale, this.quality.pixelRatioCap));
  }

  get surfacePixels(): { width: number; height: number; scale: number } {
    return {
      width: Math.round(this.width * this.scale),
      height: Math.round(this.height * this.scale),
      scale: this.scale,
    };
  }

  renderFrame(deltaSeconds: number): FrameStats {
    if (this.disposed) {
      return { frameTimeMs: 0, drawCalls: 0, instances: 0, triangles: 0, tier: this.tier };
    }
    const t0 = performance.now();
    this.animator.advance(deltaSeconds);
    const draws = this.animator.buildDraws(this.quality);
    this.lastDraws = draws;

    let triangles = 2 * TRIANGLES_PER_INSTANCE.felt + TRIANGLES_PER_INSTANCE.rail;
    const groups = new Set<string>(['table', 'markers']);
    for (const d of draws) {
      triangles += TRIANGLES_PER_INSTANCE[d.kind];
      groups.add(d.group);
    }
    groups.add('table');
    const stats: FrameStats = {
      frameTimeMs: 0,
      drawCalls: groups.size,
      instances: draws.length,
      triangles,
      tier: this.tier,
    };
    const elapsed = performance.now() - t0;
    stats.frameTimeMs = elapsed;
    this.profiler.push(elapsed);
    this.maybeDegrade();
    return stats;
  }

  private maybeDegrade(): void {
    if (!this.autoDegrade) return;
    const idx = QUALITY_ORDER.indexOf(this.tier);
    if (idx >= QUALITY_ORDER.length - 1) return;
    const budget = this.quality.frameBudgetMs;
    if (this.profiler.sampleCount >= 60 && this.profiler.p95() > budget * 1.15) {
      this.slowStreak++;
      if (this.slowStreak >= 2) {
        this.tier = QUALITY_ORDER[idx + 1]!;
        this.slowStreak = 0;
        this.profiler.reset();
        this.onTierChanged?.(this.tier, 'auto');
      }
    } else {
      this.slowStreak = 0;
    }
  }

  dispose(): void {
    this.disposed = true;
    this.lastDraws = [];
  }
}

export function createFallbackRenderer(
  animator: PokerSceneAnimator,
  options?: FallbackRendererOptions,
): FallbackRenderer {
  return new FallbackRenderer(animator, options);
}

/** Next-lower tier, or the same tier when already at the floor. */
export function degradeTier(tier: QualityTier): QualityTier {
  const idx = QUALITY_ORDER.indexOf(tier);
  return QUALITY_ORDER[Math.min(idx + 1, QUALITY_ORDER.length - 1)]!;
}
