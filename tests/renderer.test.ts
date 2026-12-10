import { describe, expect, it } from 'bun:test';
import { PokerSceneAnimator } from '../src/core/scene';
import { FallbackRenderer, FrameProfiler, degradeTier } from '../src/core/renderer';
import { QUALITY_ORDER, QUALITY_PRESETS, rgba, withAlpha } from '../src/core/types';
import { fullTableFixture, headsUpFixture } from './fixtures';

describe('quality presets', () => {
  it('are monotonic: lower tiers trade pixels/shadows/particles for headroom', () => {
    for (let i = 1; i < QUALITY_ORDER.length; i++) {
      const prev = QUALITY_PRESETS[QUALITY_ORDER[i - 1]!];
      const cur = QUALITY_PRESETS[QUALITY_ORDER[i]!];
      expect(cur.pixelRatioCap).toBeLessThanOrEqual(prev.pixelRatioCap);
      expect(cur.shadowMapSize).toBeLessThanOrEqual(prev.shadowMapSize);
      expect(cur.maxChipsPerStack).toBeLessThanOrEqual(prev.maxChipsPerStack);
      expect(cur.frameBudgetMs).toBeGreaterThanOrEqual(prev.frameBudgetMs);
    }
  });
  it('degradeTier floors at low', () => {
    expect(degradeTier('ultra')).toBe('high');
    expect(degradeTier('low')).toBe('low');
  });
});

describe('color helpers', () => {
  it('packs 0xRRGGBBAA and clamps alpha', () => {
    expect(rgba(14, 92, 58)).toBe(0x0e5c3aff);
    expect(withAlpha(0x0e5c3aff, 0.5)).toBe(0x0e5c3a80);
    expect(withAlpha(0x0e5c3aff, 2)).toBe(0x0e5c3aff);
    expect(withAlpha(0x0e5c3aff, -1)).toBe(0x0e5c3a00);
  });
});

describe('frame profiler', () => {
  it('computes mean, p95 and dropped frames over the ring window', () => {
    const p = new FrameProfiler(10);
    for (let i = 1; i <= 10; i++) p.push(i);
    expect(p.mean()).toBeCloseTo(5.5, 5);
    expect(p.p95()).toBe(10);
    expect(p.droppedFrames()).toBe(0);
    p.push(50);
    expect(p.droppedFrames()).toBe(1);
    expect(Number.isFinite(p.percentile(50))).toBe(true);
  });
  it('ignores invalid samples', () => {
    const p = new FrameProfiler(4);
    p.push(Number.NaN);
    p.push(-3);
    expect(p.sampleCount).toBe(0);
  });
});

describe('fallback renderer', () => {
  it('renders a full table within instanced-draw budgets', () => {
    const animator = new PokerSceneAnimator(fullTableFixture());
    const renderer = new FallbackRenderer(animator, { autoDegrade: false });
    const stats = renderer.renderFrame(1 / 60);
    expect(stats.drawCalls).toBeLessThanOrEqual(8);
    expect(stats.instances).toBeGreaterThan(20);
    expect(stats.triangles).toBeGreaterThan(1000);
    expect(stats.tier).toBe('high');
    expect(renderer.profiler.frames).toBe(1);
    renderer.dispose();
    expect(renderer.renderFrame(1 / 60).instances).toBe(0);
  });

  it('honors manual quality changes and clamps surface scale to the tier cap', () => {
    const animator = new PokerSceneAnimator(headsUpFixture());
    const seen: string[] = [];
    const renderer = new FallbackRenderer(animator, { onTierChanged: (t, r) => seen.push(`${r}:${t}`) });
    renderer.setQuality('low');
    expect(seen).toEqual(['manual:low']);
    renderer.resize(400, 800, 3);
    expect(renderer.surfacePixels.scale).toBe(1);
    renderer.setQuality('ultra');
    renderer.resize(400, 800, 3);
    expect(renderer.surfacePixels.scale).toBe(3);
  });

  it('auto-degrades when sustained frame times blow the budget', () => {
    const animator = new PokerSceneAnimator(headsUpFixture());
    const busy = animator.advance.bind(animator);
    animator.advance = (dt: number) => {
      const end = performance.now() + 12;
      while (performance.now() < end) { /* simulated native frame cost */ }
      return busy(dt);
    };
    const changes: string[] = [];
    const renderer = new FallbackRenderer(animator, {
      initialTier: 'ultra',
      onTierChanged: (t, r) => changes.push(`${r}:${t}`),
    });
    for (let i = 0; i < 150 && renderer.quality.tier === 'ultra'; i++) renderer.renderFrame(1 / 60);
    expect(renderer.quality.tier).not.toBe('ultra');
    expect(changes.some((c) => c.startsWith('auto:'))).toBe(true);
  }, 30000);
});

describe('sustained performance (120Hz sim, max table)', () => {
  it('600 frames: bounded draw list, no pool growth, sane wall time', () => {
    const animator = new PokerSceneAnimator(fullTableFixture());
    const renderer = new FallbackRenderer(animator, { initialTier: 'ultra', autoDegrade: false });
    animator.dealHand(0);
    const t0 = performance.now();
    let instances = 0;
    for (let i = 0; i < 600; i++) {
      const stats = renderer.renderFrame(1 / 120);
      instances = stats.instances;
      expect(stats.drawCalls).toBeLessThanOrEqual(8);
    }
    const wallMs = performance.now() - t0;
    // Generous CI bound: 600 frames of sim+drawlist build must stay far under a second-class budget.
    expect(wallMs).toBeLessThan(5000);
    const again = animator.buildDraws(QUALITY_PRESETS.ultra);
    expect(again.length).toBe(instances);
    expect(animator.timeline.time).toBeGreaterThan(4);
  });
});
