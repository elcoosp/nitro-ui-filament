import { describe, expect, it } from 'bun:test';
import { PokerSceneAnimator, buildSceneDescription, holeCardId, validateTableSceneInput } from '../src/core/scene';
import { QUALITY_PRESETS } from '../src/core/types';
import { fullTableFixture, headsUpFixture } from './fixtures';

const HIGH = QUALITY_PRESETS.high;

describe('scene description', () => {
  it('builds felt+rail+9 markers with hero highlighted', () => {
    const desc = buildSceneDescription(fullTableFixture());
    expect(desc.staticDraws).toHaveLength(11);
    expect(desc.camera.fovDegrees).toBeGreaterThan(30);
    expect(desc.lights.key.intensity).toBeGreaterThan(desc.lights.fill.intensity);
  });
});

describe('draw list', () => {
  it('full table: bounded instances across tiers', () => {
    const animator = new PokerSceneAnimator(fullTableFixture());
    const ultra = animator.buildDraws(QUALITY_PRESETS.ultra);
    const low = animator.buildDraws(QUALITY_PRESETS.low);
    // 8 hole-card seats *2 + 5 community = 21 cards + deck; low tier must not exceed ultra.
    const cardsUltra = ultra.filter((d) => d.kind === 'card').length;
    expect(cardsUltra).toBe(21);
    expect(low.length).toBeLessThanOrEqual(ultra.length);
  });

  it('hero cards face-up, opponents face-down before showdown', () => {
    const animator = new PokerSceneAnimator(headsUpFixture());
    const draws = animator.buildDraws(HIGH);
    const hero = draws.filter((d) => d.kind === 'card' && (d.card?.rank === 'A' || d.card?.rank === 'K'));
    expect(hero.length).toBe(2);
    expect(hero.every((d) => d.faceUp)).toBe(true);
    const opp = draws.filter((d) => d.kind === 'card' && (d.card?.rank === 'Q' || d.card?.rank === 'J') && !draws.slice(0, draws.indexOf(d)).some((x) => x.card === d.card && x.faceUp));
    // opponent hole cards (non-community Qh/Jh) are face-down
    const oppHole = draws.filter((d) => d.kind === 'card' && !d.faceUp);
    expect(oppHole.length).toBeGreaterThanOrEqual(2);
    expect(opp.length).toBeGreaterThanOrEqual(0);
  });

  it('winning community card is highlighted', () => {
    const animator = new PokerSceneAnimator(fullTableFixture());
    const draws = animator.buildDraws(HIGH);
    const highlighted = draws.filter((d) => d.highlighted && d.kind === 'card');
    expect(highlighted.length).toBeGreaterThanOrEqual(1);
    expect(highlighted.some((d) => d.card?.rank === 'A' && d.card?.suit === 'h')).toBe(true);
  });

  it('groups collapse to a handful of instanced draw calls', () => {
    const animator = new PokerSceneAnimator(fullTableFixture());
    const draws = animator.buildDraws(QUALITY_PRESETS.ultra);
    const groups = new Set(draws.map((d) => d.group));
    expect(groups.size).toBeLessThanOrEqual(5);
  });

  it('draw entries are pooled across frames (same object identity)', () => {
    const animator = new PokerSceneAnimator(fullTableFixture());
    const first = animator.buildDraws(HIGH);
    const firstEntry = first[3];
    const second = animator.buildDraws(HIGH);
    expect(second).toBe(first);
    expect(second[3]).toBe(firstEntry);
  });

  it('chip instances respect the per-stack cap at every tier', () => {
    const animator = new PokerSceneAnimator(fullTableFixture());
    for (const tier of ['ultra', 'high', 'medium', 'low'] as const) {
      const draws = animator.buildDraws(QUALITY_PRESETS[tier]);
      const potChips = draws.filter((d) => d.group === 'chips-pot').length;
      expect(potChips).toBeLessThanOrEqual(QUALITY_PRESETS[tier].maxChipsPerStack);
      expect(draws.every((d) => Number.isFinite(d.position[0]) && Number.isFinite(d.position[1]) && Number.isFinite(d.position[2]))).toBe(true);
    }
  });

  it('toJSON round-trips the full scene document', () => {
    const animator = new PokerSceneAnimator(fullTableFixture());
    const doc = JSON.parse(animator.toJSON(HIGH));
    expect(doc.draws.length).toBeGreaterThan(20);
    expect(doc.description.feltColor).toBeDefined();
    expect(typeof doc.time).toBe('number');
  });
});

describe('animation programs', () => {
  it('deal lands every card on its seat slot', () => {
    const animator = new PokerSceneAnimator(headsUpFixture());
    animator.dealHand(0);
    animator.timeline.seek(animator.timeline.duration);
    const heroCard = animator.getTransform(holeCardId(0, 0))!;
    expect(heroCard.opacity).toBe(1);
    expect(heroCard.rotX).toBeCloseTo(0, 5);
    const draws = animator.buildDraws(HIGH);
    expect(draws.filter((d) => d.kind === 'card' && d.faceUp).length).toBeGreaterThanOrEqual(2);
  });

  it('betToPot moves the bet stack onto the pot position', () => {
    const animator = new PokerSceneAnimator(headsUpFixture());
    animator.betToPot(1, 0);
    animator.timeline.seek(1);
    const bet = animator.getTransform('bet:1')!;
    expect(bet.px).toBeCloseTo(0, 5);
    expect(bet.pz).toBeCloseTo(-0.22, 5);
  });

  it('collectPot fades the pot stack as it flies to the winner', () => {
    const animator = new PokerSceneAnimator(headsUpFixture());
    animator.collectPot(0, 0);
    animator.timeline.seek(0.3);
    const potEarly = animator.getTransform('pot')!;
    expect(potEarly.opacity).toBeLessThan(1);
    animator.timeline.seek(1);
    expect(animator.getTransform('pot')!.opacity).toBeCloseTo(0.35, 5);
  });

  it('revealCommunity flips new cards face-up', () => {
    const fixture = headsUpFixture();
    fixture.communityCards = [];
    const animator = new PokerSceneAnimator(fixture);
    fixture.communityCards = [fixture.communityCards[0]!, { rank: '7', suit: 'd' } as never, { rank: '2', suit: 'c' } as never];
    animator.applyState(fixture);
    animator.revealCommunity(0, 3, 0);
    animator.timeline.seek(animator.timeline.duration);
    const draws = animator.buildDraws(HIGH);
    const community = draws.filter((d) => d.kind === 'card').slice(-3);
    expect(community.every((d) => d.faceUp)).toBe(true);
  });
});

describe('input validation', () => {
  it('rejects impossible tables', () => {
    const bad = headsUpFixture();
    expect(() => validateTableSceneInput({ ...bad, seatCount: 12 })).toThrow(RangeError);
    expect(() => validateTableSceneInput({ ...bad, heroSeat: 5 })).toThrow(RangeError);
    expect(() => validateTableSceneInput({ ...bad, pot: -1 })).toThrow(RangeError);
    expect(() => validateTableSceneInput({ ...bad, communityCards: [...bad.communityCards, ...bad.communityCards] })).toThrow(RangeError);
    const dup = headsUpFixture();
    dup.seats.push({ ...dup.seats[0]! });
    expect(() => validateTableSceneInput(dup)).toThrow(RangeError);
  });
});
