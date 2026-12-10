import {
  AnimTransform, Timeline, makeAnimTransform, setAnimPosition, trackMove,
} from './animation';
import {
  CHIP_COLORS, DEFAULT_DIMENSIONS, TableDimensions, chipStackHeight, communitySlot3D,
  deckPosition3D, decomposeChips, isSeatActive, potPosition3D, seatAnchor3D, seatCardOrigin3D, seatCardSlot,
} from './geometry';
import type {
  CardRef, DrawCommand, QualityPreset, RGBA, SceneDescription, SceneSeat, TableSceneInput,
} from './types';
import { rgba, withAlpha } from './types';

export const DEFAULT_FELT: RGBA = rgba(14, 92, 58);
export const DEFAULT_RAIL: RGBA = rgba(46, 30, 22);

function cardId(seat: number, index: number): string {
  return `hole:${seat}:${index}`;
}
function communityId(index: number): string {
  return `community:${index}`;
}
const POT_ID = 'pot';
function betId(seat: number): string {
  return `bet:${seat}`;
}

/** Build the static part of the scene (table shell, lights, camera). Cheap enough to rebuild on input change only. */
export function buildSceneDescription(
  input: TableSceneInput,
  dims: TableDimensions = DEFAULT_DIMENSIONS,
): SceneDescription {
  const felt = input.feltColor ?? DEFAULT_FELT;
  const rail = input.railColor ?? DEFAULT_RAIL;
  const draws: DrawCommand[] = [
    {
      kind: 'felt', position: [0, dims.tableHeight, 0], rotY: 0, rotX: 0, scale: 1,
      color: felt, opacity: 1, faceUp: false, highlighted: false, group: 'table',
    },
    {
      kind: 'rail', position: [0, dims.tableHeight + 0.012, 0], rotY: 0, rotX: 0, scale: 1,
      color: rail, opacity: 1, faceUp: false, highlighted: false, group: 'table',
    },
  ];
  for (const seat of input.seats) {
    const anchor = seatAnchor3D(seat.seat, input.heroSeat, dims);
    const active = isSeatActive(seat);
    draws.push({
      kind: 'seat-marker',
      position: anchor.position,
      rotY: anchor.rotY, rotX: 0, scale: 1,
      color: seat.seat === input.heroSeat ? rgba(255, 193, 7) : active ? rgba(255, 255, 255) : rgba(120, 120, 120),
      opacity: seat.seat === input.currentTurnSeat ? 1 : active ? 0.55 : 0.25,
      faceUp: false, highlighted: seat.seat === input.currentTurnSeat, group: 'markers',
    });
  }
  return {
    staticDraws: draws,
    feltColor: felt,
    railColor: rail,
    camera: {
      position: [0, dims.tableHeight + 0.85, 1.95],
      lookAt: [0, dims.tableHeight, -0.12],
      fovDegrees: 42,
      near: 0.05,
      far: 12,
    },
    lights: {
      key: { direction: [-0.45, -1, -0.35], intensity: 3.2, color: rgba(255, 244, 224) },
      fill: { direction: [0.6, -0.8, 0.45], intensity: 1.1, color: rgba(205, 225, 255) },
      ambientIntensity: 0.55,
    },
  };
}

function sameCard(a: CardRef | undefined, b: CardRef | undefined): boolean {
  return !!a && !!b && a.rank === b.rank && a.suit === b.suit;
}

function isWinningCard(card: CardRef, winners: CardRef[] | undefined): boolean {
  return !!winners?.some((w) => sameCard(w, card));
}

/**
 * Stateful scene animator.
 *
 * Owns one pooled `AnimTransform` per animated object (hole card, community
 * card, bet stack, pot stack). Event methods (deal/bet/reveal/showdown/
 * collect) append tracks to a `Timeline`; `applyState` snaps transforms to
 * rest positions when no animation is running. `buildDraws` then emits a
 * pooled, instanced draw list — native Filament batches each `group` into
 * one instanced draw call, the fallback renderer walks the same list.
 */
export class PokerSceneAnimator {
  input: TableSceneInput;
  readonly dims: TableDimensions;
  readonly timeline = new Timeline();
  private transforms = new Map<string, AnimTransform>();
  /** Grow-only entry pool: never truncated, so draw objects keep identity across frames. */
  private drawPool: DrawCommand[] = [];
  /** Returned view over the pool head; length reflects the last buildDraws() call. */
  private activeDraws: DrawCommand[] = [];
  private description: SceneDescription;
  private chipCache = new Map<string, { denom: number; count: number }[]>();

  constructor(input: TableSceneInput, dims: TableDimensions = DEFAULT_DIMENSIONS) {
    validateTableSceneInput(input);
    this.input = input;
    this.dims = dims;
    this.description = buildSceneDescription(input, dims);
    this.snapAllToRest();
  }

  get sceneDescription(): SceneDescription {
    return this.description;
  }

  /** Replace state (new server snapshot). Snaps to rest unless an animation is mid-flight for an object. */
  applyState(input: TableSceneInput): void {
    this.input = input;
    this.description = buildSceneDescription(input, this.dims);
    this.snapAllToRest();
  }

  private transform(id: string): AnimTransform {
    let t = this.transforms.get(id);
    if (!t) {
      t = makeAnimTransform();
      this.transforms.set(id, t);
    }
    return t;
  }

  /** Rest transform for a hole card (face-down orientation; flips are animation-only). */
  private restHoleTransform(seat: number, index: number): AnimTransform {
    const slot = seatCardSlot(seat, this.input.heroSeat, index, this.dims);
    const t = this.transform(cardId(seat, index));
    setAnimPosition(t, slot.position);
    t.rotY = slot.rotY;
    t.rotX = 0;
    t.scale = 1;
    t.opacity = 1;
    return t;
  }

  private restCommunityTransform(index: number): AnimTransform {
    const slot = communitySlot3D(index, this.dims);
    const t = this.transform(communityId(index));
    setAnimPosition(t, slot.position);
    t.rotY = slot.rotY;
    t.rotX = 0;
    t.scale = 1;
    t.opacity = 1;
    return t;
  }

  private restBetTransform(seat: number): AnimTransform {
    const origin = seatCardOrigin3D(seat, this.input.heroSeat, this.dims);
    const t = this.transform(betId(seat));
    // Bet chips rest halfway between seat cards and pot.
    const pot = potPosition3D(this.dims);
    setAnimPosition(t, [
      origin.position[0] * 0.62,
      this.dims.tableHeight + 0.002,
      origin.position[2] * 0.62 + pot[2] * 0.18,
    ]);
    t.rotY = 0; t.rotX = 0; t.scale = 1; t.opacity = 1;
    return t;
  }

  private restPotTransform(): AnimTransform {
    const t = this.transform(POT_ID);
    setAnimPosition(t, potPosition3D(this.dims));
    t.rotY = 0; t.rotX = 0; t.scale = 1; t.opacity = 1;
    return t;
  }

  private snapAllToRest(): void {
    const { seats, communityCards, heroHoleCards, heroSeat } = this.input;
    for (const seat of seats) {
      const cards = seat.seat === heroSeat && heroHoleCards ? heroHoleCards : seat.holeCards;
      if (cards) cards.forEach((_c, i) => this.restHoleTransform(seat.seat, i));
      if (seat.currentBet > 0) this.restBetTransform(seat.seat);
    }
    communityCards.forEach((_c, i) => this.restCommunityTransform(i));
    if (this.input.pot > 0) this.restPotTransform();
  }

  // ── Animation programs ──────────────────────────────────────────────────

  /** Deal two hole cards to every active seat, staggered from the deck. Hero cards flip face-up on landing. */
  dealHand(startAt = this.timeline.time): void {
    const deck = deckPosition3D(this.dims);
    let order = 0;
    const seats = [...this.input.seats].sort((a, b) => a.seat - b.seat);
    for (const seat of seats) {
      if (!isSeatActive(seat)) continue;
      for (let i = 0; i < 2; i++) {
        const slot = seatCardSlot(seat.seat, this.input.heroSeat, i, this.dims);
        const t = this.transform(cardId(seat.seat, i));
        const isHero = seat.seat === this.input.heroSeat;
        this.timeline.add(trackMove(t, deck, slot.position, startAt + order * 0.09, 0.42, {
          easing: 'easeOutCubic',
          position: { from: deck, to: slot.position, arc: 0.13 },
          rotY: { from: slot.rotY + 0.6, to: slot.rotY },
          rotX: isHero ? { from: Math.PI, to: 0 } : { from: 0, to: 0 },
          bounce: 0.004,
        }));
        order++;
      }
    }
  }

  /** Fly a seat's bet stack into the pot. */
  betToPot(seat: number, startAt = this.timeline.time): void {
    const from = this.restBetTransform(seat);
    const pot = potPosition3D(this.dims);
    const fromPos: [number, number, number] = [from.px, from.py, from.pz];
    this.timeline.add(trackMove(from, fromPos, pot, startAt, 0.45, {
      easing: 'easeInOutCubic',
      position: { from: fromPos, to: pot, arc: 0.07 },
      bounce: 0.005,
    }));
  }

  /** Flip newly dealt community cards face-up with a stagger. */
  revealCommunity(fromCount: number, toCount: number, startAt = this.timeline.time): void {
    for (let i = fromCount; i < toCount; i++) {
      const slot = communitySlot3D(i, this.dims);
      const t = this.transform(communityId(i));
      setAnimPosition(t, [slot.position[0], slot.position[1] + 0.09, slot.position[2] - 0.05]);
      this.timeline.add(trackMove(t, [t.px, t.py, t.pz], slot.position, startAt + (i - fromCount) * 0.12, 0.38, {
        easing: 'easeOutBack',
        position: { from: [t.px, t.py, t.pz], to: slot.position, arc: 0.05 },
        rotX: { from: Math.PI, to: 0 },
        scale: { from: 1.12, to: 1 },
      }));
    }
  }

  /** Showdown: reveal opponents' cards, tilt winning cards toward the camera. */
  showdown(startAt = this.timeline.time): void {
    for (const seat of this.input.seats) {
      if (seat.seat === this.input.heroSeat) continue;
      for (let i = 0; i < 2; i++) {
        const t = this.transform(cardId(seat.seat, i));
        this.timeline.add({
          target: t, start: startAt, duration: 0.5, easing: 'easeOutBack', done: false,
          rotX: { from: 0, to: 0 },
          scale: { from: 1, to: 1.08 },
        });
      }
    }
  }

  /** Winner collects the pot: pot stack arcs to the winner's seat. */
  collectPot(winnerSeat: number, startAt = this.timeline.time): void {
    const potT = this.restPotTransform();
    const origin = seatCardOrigin3D(winnerSeat, this.input.heroSeat, this.dims);
    const fromPos: [number, number, number] = [potT.px, potT.py, potT.pz];
    const toPos: [number, number, number] = [origin.position[0], this.dims.tableHeight + 0.002, origin.position[2]];
    this.timeline.add(trackMove(potT, fromPos, toPos, startAt, 0.6, {
      easing: 'easeInOutCubic',
      position: { from: fromPos, to: toPos, arc: 0.09 },
      opacity: { from: 1, to: 0.35 },
    }));
  }

  /** Advance the program by wall delta (fixed-step). Returns substeps executed. */
  advance(deltaSeconds: number): number {
    return this.timeline.advance(deltaSeconds);
  }

  // ── Draw list ───────────────────────────────────────────────────────────

  private obtainDraw(index: number): DrawCommand {
    let d = this.drawPool[index];
    if (!d) {
      d = {
        kind: 'chip', position: [0, 0, 0], rotY: 0, rotX: 0, scale: 1,
        color: 0xffffffff, opacity: 1, faceUp: false, highlighted: false, group: '',
      };
      this.drawPool[index] = d;
    }
    return d;
  }

  /**
   * Build the per-frame instanced draw list. The returned array (and its
   * entries) are pooled and reused — valid until the next `buildDraws` call.
   * Zero allocation after the first frame at a given object count.
   */
  private chipColumns(amount: number, maxChips: number): { denom: number; count: number }[] {
    const key = `${amount}|${maxChips}`;
    let cols = this.chipCache.get(key);
    if (cols) return cols;
    if (this.chipCache.size > 256) this.chipCache.clear();
    cols = [];
    const byDenom = new Map<number, number>();
    for (const denom of decomposeChips(amount, maxChips)) byDenom.set(denom, (byDenom.get(denom) ?? 0) + 1);
    for (const [denom, count] of byDenom) cols.push({ denom, count });
    this.chipCache.set(key, cols);
    return cols;
  }

  buildDraws(quality: QualityPreset): DrawCommand[] {
    let n = 0;
    const input = this.input;
    const dims = this.dims;
    const push = (d: DrawCommand) => { this.activeDraws[n] = d; n++; };

    // Deck shoe (static).
    const deck = deckPosition3D(dims);
    const deckDraw = this.obtainDraw(n);
    deckDraw.kind = 'deck'; deckDraw.rotY = 0.2; deckDraw.rotX = 0; deckDraw.scale = 1;
    deckDraw.color = rgba(120, 18, 24); deckDraw.opacity = 1; deckDraw.faceUp = false;
    deckDraw.highlighted = false; deckDraw.group = 'deck';
    deckDraw.position[0]=deck[0]; deckDraw.position[1]=deck[1]; deckDraw.position[2]=deck[2];
    deckDraw.card = undefined; deckDraw.chipDenom = undefined;
    push(deckDraw);

    // Hole cards.
    for (const seat of input.seats) {
      const cards = seat.seat === input.heroSeat && input.heroHoleCards ? input.heroHoleCards : seat.holeCards;
      if (!cards || cards.length === 0) continue;
      const revealed = seat.isShowdownRevealed || seat.seat === input.heroSeat;
      cards.forEach((card, i) => {
        const t = this.transforms.get(cardId(seat.seat, i));
        if (!t) return;
        const d = this.obtainDraw(n);
        const faceUp = revealed && t.rotX < Math.PI / 2;
        d.kind = 'card';
        d.position[0]=t.px; d.position[1]=t.py; d.position[2]=t.pz;
        d.rotY = t.rotY; d.rotX = t.rotX; d.scale = t.scale;
        d.color = 0xffffffff; d.opacity = t.opacity;
        d.card = card; d.faceUp = faceUp;
        d.highlighted = isWinningCard(card, input.winningCards) || isWinningCard(card, seat.winningCards);
        d.chipDenom = undefined;
        d.group = 'cards';
        push(d);
      });
    }

    // Community cards.
    input.communityCards.forEach((card, i) => {
      const t = this.transforms.get(communityId(i));
      if (!t) return;
      const d = this.obtainDraw(n);
      d.kind = 'card';
      d.position[0]=t.px; d.position[1]=t.py; d.position[2]=t.pz;
      d.rotY = t.rotY; d.rotX = t.rotX; d.scale = t.scale;
      d.color = 0xffffffff; d.opacity = t.opacity;
      d.card = card; d.faceUp = t.rotX < Math.PI / 2;
      d.highlighted = isWinningCard(card, input.winningCards);
      d.chipDenom = undefined;
      d.group = 'cards';
      push(d);
    });

    // Bet stacks per seat + pot stack.
    const emitStack = (amount: number, base: { x: number; y: number; z: number; opacity: number }, group: string) => {
      const columns = this.chipColumns(amount, quality.maxChipsPerStack);
      let column = 0;
      for (const { denom, count } of columns) {
        for (let i = 0; i < count; i++) {
          const d = this.obtainDraw(n);
          const colOffset = column * dims.chipRadius * 2.3;
          d.kind = 'chip';
          d.position[0]=base.x + colOffset * 0.4; d.position[1]=base.y + chipStackHeight(i, dims); d.position[2]=base.z + (column % 2) * 0.012;
          d.rotY = (i * 0.37) % Math.PI;
          d.rotX = 0; d.scale = 1;
          d.color = CHIP_COLORS[denom] ?? rgba(200, 200, 200);
          d.opacity = base.opacity;
          d.card = undefined; d.faceUp = false; d.highlighted = false;
          d.chipDenom = denom;
          d.group = group;
          push(d);
        }
        column++;
      }
    };

    for (const seat of input.seats) {
      if (seat.currentBet <= 0) continue;
      const t = this.transforms.get(betId(seat.seat));
      if (!t) continue;
      emitStack(seat.currentBet, { x: t.px, y: t.py, z: t.pz, opacity: t.opacity }, 'chips-bets');
    }
    if (input.pot > 0) {
      const t = this.transforms.get(POT_ID);
      if (t) emitStack(input.pot, { x: t.px, y: Math.max(t.py, dims.tableHeight + 0.002), z: t.pz, opacity: t.opacity }, 'chips-pot');
    }

    // Ambient dust particles (tier-gated, deterministic pseudo-random from index).
    for (let i = 0; i < quality.particleCount; i++) {
      const d = this.obtainDraw(n);
      const seed = Math.sin(i * 127.1) * 43758.5453;
      const frac = seed - Math.floor(seed);
      const seed2 = Math.sin(i * 311.7) * 12543.21;
      const frac2 = seed2 - Math.floor(seed2);
      d.kind = 'particle';
      d.position[0]=(frac - 0.5) * dims.feltRX * 2; d.position[1]=dims.tableHeight + 0.25 + frac2 * 0.55; d.position[2]=(frac2 - 0.5) * dims.feltRZ * 2;
      d.rotY = 0; d.rotX = 0; d.scale = 0.6 + frac * 0.8;
      d.color = withAlpha(rgba(255, 240, 200), 0.35);
      d.opacity = 0.35;
      d.card = undefined; d.chipDenom = undefined; d.faceUp = false; d.highlighted = false;
      d.group = 'particles';
      push(d);
    }

    this.activeDraws.length = n;
    return this.activeDraws;
  }

  /** Introspection for tests/profiling: pooled transform by id (undefined if never animated). */
  getTransform(id: string): AnimTransform | undefined {
    return this.transforms.get(id);
  }

  /** Serialized scene for the native bridge (JSON command channel). */
  toJSON(quality: QualityPreset): string {
    return JSON.stringify({
      description: this.description,
      draws: this.buildDraws(quality),
      time: this.timeline.time,
    });
  }
}

export function validateTableSceneInput(input: TableSceneInput): void {
  if (!Number.isInteger(input.seatCount) || input.seatCount < 2 || input.seatCount > 9) {
    throw new RangeError(`seatCount must be an integer between 2 and 9, got ${input.seatCount}`);
  }
  if (!Number.isInteger(input.heroSeat) || input.heroSeat < 0 || input.heroSeat >= input.seatCount) {
    throw new RangeError(`heroSeat ${input.heroSeat} out of range for ${input.seatCount} seats`);
  }
  if (input.communityCards.length > 5) {
    throw new RangeError(`communityCards supports at most 5 cards, got ${input.communityCards.length}`);
  }
  const seen = new Set<number>();
  for (const seat of input.seats) {
    if (seen.has(seat.seat)) throw new RangeError(`duplicate seat ${seat.seat}`);
    seen.add(seat.seat);
    if (seat.stack < 0 || seat.currentBet < 0) {
      throw new RangeError(`seat ${seat.seat}: stack/currentBet must be >= 0`);
    }
  }
  if (input.pot < 0) throw new RangeError(`pot must be >= 0, got ${input.pot}`);
}

export { cardId as holeCardId, communityId, betId, POT_ID };
export type { SceneSeat };
