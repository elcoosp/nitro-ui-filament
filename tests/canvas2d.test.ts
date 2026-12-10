import { describe, expect, it } from 'bun:test';
import { Canvas2DPainter } from '../src/core/canvas2d';
import { PokerSceneAnimator } from '../src/core/scene';
import { QUALITY_PRESETS } from '../src/core/types';
import { headsUpFixture } from './fixtures';

function fakeCanvas() {
  const calls: string[] = [];
  const gradient = { addColorStop: (_o: number, _c: string) => { calls.push('addColorStop'); } };
  const ctx = {
    fillStyle: '', strokeStyle: '', lineWidth: 0, font: '', textAlign: '', textBaseline: '',
    clearRect: () => calls.push('clearRect'),
    save: () => calls.push('save'), restore: () => calls.push('restore'),
    translate: () => calls.push('translate'), rotate: () => calls.push('rotate'),
    scale: () => {}, fillRect: () => calls.push('fillRect'), strokeRect: () => calls.push('strokeRect'),
    beginPath: () => calls.push('beginPath'),
    ellipse: () => calls.push('ellipse'), fill: () => calls.push('fill'), stroke: () => calls.push('stroke'),
    fillText: (t: string) => calls.push(`fillText:${t}`),
    createRadialGradient: () => gradient,
  };
  return { canvas: { width: 800, height: 600, getContext: () => ctx }, calls };
}

describe('Canvas2D fallback painter', () => {
  it('paints felt, hero faces and chips without throwing', () => {
    const { canvas, calls } = fakeCanvas();
    const animator = new PokerSceneAnimator(headsUpFixture());
    const painter = new Canvas2DPainter(canvas as never);
    painter.paint(animator.sceneDescription, animator.buildDraws(QUALITY_PRESETS.high));
    expect(calls).toContain('clearRect');
    expect(calls.some((c) => c.startsWith('fillText:A'))).toBe(true);
    expect(calls.some((c) => c.startsWith('fillText:K'))).toBe(true);
    expect(calls).toContain('ellipse');
  });

  it('throws when no 2d context exists', () => {
    expect(() => new Canvas2DPainter({ width: 10, height: 10, getContext: () => null } as never)).toThrow();
  });
});
