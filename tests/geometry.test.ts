import { describe, expect, it } from 'bun:test';
import {
  CHIP_COLORS, DESKTOP_OVERLAY_POSITIONS, POT_OVERLAY_MOBILE, communitySlot3D,
  decomposeChips, getPositionIndex, mobileOverlayPositions, potPosition3D, seatAnchor3D, seatCardSlot,
} from '../src/core/geometry';

describe('canonical overlay positions (PWA parity)', () => {
  it('desktop hero sits bottom-center, last seat top-left', () => {
    expect(DESKTOP_OVERLAY_POSITIONS[0]).toEqual({ left: '50%', top: '82%', transform: 'translate(-50%, -50%)' });
    expect(DESKTOP_OVERLAY_POSITIONS[8]).toEqual({ left: '8%', top: '72%', transform: 'translate(-50%, -50%)' });
    expect(DESKTOP_OVERLAY_POSITIONS).toHaveLength(9);
  });

  it('mobile hero is flush at the bottom, sides descend 70/50/30/10', () => {
    const m = mobileOverlayPositions();
    expect(m[0]!.bottom).toBe('10px');
    expect(m[0]!.left).toBe('50%');
    expect(m[1]!.top).toBe('70%');
    expect(m[4]!.top).toBe('10%');
    expect(m[5]!.top).toBe('10%');
    expect(m[8]!.top).toBe('70%');
  });

  it('pot overlay matches the canonical mobile anchor', () => {
    expect(POT_OVERLAY_MOBILE).toEqual({ left: '50%', top: '14%', transform: 'translate(-50%, -50%)' });
  });

  it('position index wraps around the hero', () => {
    expect(getPositionIndex(3, 3)).toBe(0);
    expect(getPositionIndex(4, 3)).toBe(1);
    expect(getPositionIndex(2, 3)).toBe(8);
    expect(getPositionIndex(0, 8)).toBe(1);
  });
});

describe('3D table geometry', () => {
  it('hero anchor is nearest the camera (+Z largest)', () => {
    const hero = seatAnchor3D(2, 2);
    expect(hero.position[2]).toBeGreaterThan(0.6);
    expect(Math.abs(hero.position[0])).toBeLessThan(0.05);
    for (let s = 0; s < 9; s++) {
      if (s === 2) continue;
      expect(seatAnchor3D(s, 2).position[2]).toBeLessThan(hero.position[2]);
    }
  });

  it('all nine anchors lie on the rail ellipse', () => {
    for (let s = 0; s < 9; s++) {
      const { position } = seatAnchor3D(s, 0);
      const v = (position[0] / 1.538) ** 2 + (position[2] / 0.868) ** 2;
      expect(v).toBeCloseTo(1, 5);
    }
  });

  it('community slots are evenly spaced and centered', () => {
    const slots = [0, 1, 2, 3, 4].map((i) => communitySlot3D(i).position[0]);
    expect(slots[2]).toBe(0);
    for (let i = 1; i < 5; i++) expect(slots[i]! - slots[i - 1]!).toBeCloseTo(slots[1]! - slots[0]!, 10);
  });

  it('pot sits above the felt center line', () => {
    const pot = potPosition3D();
    expect(pot[0]).toBe(0);
    expect(pot[2]).toBeLessThan(0);
    expect(pot[1]).toBeCloseTo(0.782, 5);
  });

  it('seat cards fan apart from the seat origin and stack by index', () => {
    const a = seatCardSlot(0, 0, 0);
    const b = seatCardSlot(0, 0, 1);
    expect(Math.abs(b.position[0] - a.position[0])).toBeCloseTo(0.071, 5);
    expect(b.position[1]).toBeGreaterThan(a.position[1]);
  });
});

describe('chip decomposition', () => {
  it('greedy largest-first decomposition sums exactly', () => {
    const chips = decomposeChips(1873, 24);
    expect(chips.reduce((a, b) => a + b, 0)).toBe(1873);
    expect(chips[0]).toBe(1000);
  });

  it('respects the instance cap', () => {
    expect(decomposeChips(999999, 6)).toHaveLength(6);
    expect(decomposeChips(100, 0)).toEqual([]);
  });

  it('rejects invalid amounts', () => {
    expect(decomposeChips(-5, 10)).toEqual([]);
    expect(decomposeChips(Number.NaN, 10)).toEqual([]);
    expect(decomposeChips(0, 10)).toEqual([]);
  });

  it('every denomination has a color', () => {
    for (const d of [1, 5, 25, 100, 500, 1000]) expect(CHIP_COLORS[d]).toBeDefined();
  });
});
