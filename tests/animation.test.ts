import { describe, expect, it } from 'bun:test';
import {
  EASINGS, SIM_DT, SIM_HZ, Timeline, evaluateTrack, makeAnimTransform, trackMove,
} from '../src/core/animation';

describe('easings', () => {
  it('hit exact endpoints', () => {
    for (const [, fn] of Object.entries(EASINGS)) {
      expect(fn(0)).toBeCloseTo(0, 10);
      expect(fn(1)).toBeCloseTo(1, 10);
    }
  });
  it('easeOutCubic is fast early', () => {
    expect(EASINGS.easeOutCubic(0.5)).toBeCloseTo(0.875, 10);
  });
});

describe('track evaluation', () => {
  it('spring settles exactly at 1 by the end', () => {
    const target = makeAnimTransform();
    const track = {
      target, start: 0, duration: 0.8, easing: 'spring' as const, done: false,
      position: { from: [0, 0, 0] as const, to: [2, 0, 0] as const },
      spring: { stiffness: 90, damping: 14 },
    };
    evaluateTrack(track, 0.8, target);
    expect(target.px).toBe(2);
    evaluateTrack(track, 0, target);
    expect(target.px).toBeCloseTo(0, 6);
  });

  it('arc lifts the midpoint above the straight line', () => {
    const target = makeAnimTransform();
    const track = trackMove(target, [0, 1, 0], [2, 1, 0], 0, 1, { easing: 'linear', position: { from: [0, 1, 0], to: [2, 1, 0], arc: 0.2 } });
    evaluateTrack(track, 0.5, target);
    expect(target.py).toBeGreaterThan(1.15);
  });
});

describe('timeline determinism', () => {
  function program() {
    const tl = new Timeline();
    const a = makeAnimTransform();
    const b = makeAnimTransform();
    tl.add(trackMove(a, [0, 0, 0], [3, 0.5, -1], 0.1, 0.6, { easing: 'easeInOutCubic' }));
    tl.add(trackMove(b, [1, 2, 1], [1, 2, 4], 0.3, 0.5, { easing: 'spring', spring: { stiffness: 60, damping: 10 } }));
    return { tl, a, b };
  }

  it('seek(t) equals stepping to t', () => {
    const stepped = program();
    let t = 0;
    while (t < 0.75) { stepped.tl.advance(1 / 60); t = stepped.tl.time; }
    const seeked = program();
    seeked.tl.seek(stepped.tl.time);
    expect(seeked.a.px).toBeCloseTo(stepped.a.px, 10);
    expect(seeked.a.py).toBeCloseTo(stepped.a.py, 10);
    expect(seeked.b.pz).toBeCloseTo(stepped.b.pz, 10);
  });

  it('advance executes fixed 120Hz substeps', () => {
    const { tl } = program();
    expect(tl.advance(1 / 60)).toBe(2);
    expect(tl.advance(1 / 120)).toBe(1);
    expect(SIM_HZ * SIM_DT).toBeCloseTo(1, 10);
  });

  it('huge deltas are clamped (no spiral of death)', () => {
    const { tl } = program();
    const steps = tl.advance(10);
    expect(steps).toBeLessThanOrEqual(SIM_HZ);
  });

  it('onDone fires exactly once, and re-arms after scrubbing back', () => {
    const tl = new Timeline();
    const target = makeAnimTransform();
    let calls = 0;
    tl.add({ ...trackMove(target, [0, 0, 0], [1, 0, 0], 0, 0.5), onDone: () => { calls++; } });
    tl.seek(0.6);
    tl.seek(0.7);
    expect(calls).toBe(1);
    tl.seek(0.2);
    tl.seek(0.6);
    expect(calls).toBe(2);
  });

  it('finished flips only at program end', () => {
    const { tl } = program();
    tl.seek(0.79);
    expect(tl.finished).toBe(false);
    tl.seek(0.8);
    expect(tl.finished).toBe(true);
  });
});
