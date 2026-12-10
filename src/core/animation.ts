import type { Vec3 } from './types';

/**
 * Deterministic animation engine.
 *
 * Design constraints (full-performance mobile):
 * - Fixed-step simulation at SIM_HZ with an accumulator; rendering interpolates
 *   but every track is a pure function of simulation time, so `seek(t)` and
 *   stepping to `t` produce identical transforms (verified by tests).
 * - Zero allocation in the hot loop: tracks write into preallocated vectors.
 * - No Date.now()/Math.random() inside evaluation — determinism first.
 */

export const SIM_HZ = 120;
export const SIM_DT = 1 / SIM_HZ;

export type EasingName = 'linear' | 'easeOutCubic' | 'easeInOutCubic' | 'easeOutBack' | 'easeOutQuart' | 'spring';

export const EASINGS: Record<Exclude<EasingName, 'spring'>, (t: number) => number> = {
  linear: (t) => t,
  easeOutCubic: (t) => 1 - Math.pow(1 - t, 3),
  easeInOutCubic: (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2),
  easeOutBack: (t) => {
    const c1 = 1.70158;
    const c3 = c1 + 1;
    return 1 + c3 * Math.pow(t - 1, 3) + c1 * Math.pow(t - 1, 2);
  },
  easeOutQuart: (t) => 1 - Math.pow(1 - t, 4),
};

export function clamp01(t: number): number {
  return t < 0 ? 0 : t > 1 ? 1 : t;
}

/** Animated transform mutated in place by tracks (pooled, never reallocated per frame). */
export interface AnimTransform {
  px: number; py: number; pz: number;
  rotY: number; rotX: number;
  scale: number;
  opacity: number;
}

export function makeAnimTransform(): AnimTransform {
  return { px: 0, py: 0, pz: 0, rotY: 0, rotX: 0, scale: 1, opacity: 1 };
}

export function setAnimPosition(t: AnimTransform, p: Vec3): void {
  t.px = p[0]; t.py = p[1]; t.pz = p[2];
}

export interface Vec3Keyframes {
  from: Vec3;
  to: Vec3;
  /** Arc height added mid-flight (parabolic), meters. */
  arc?: number;
}

/**
 * One track drives one AnimTransform over [start, start+duration].
 * Evaluation is a pure function of absolute time — seeking is free and exact.
 */
export interface Track {
  target: AnimTransform;
  start: number;
  duration: number;
  easing: EasingName;
  position?: Vec3Keyframes;
  rotY?: { from: number; to: number };
  rotX?: { from: number; to: number };
  scale?: { from: number; to: number };
  opacity?: { from: number; to: number };
  /** Optional vertical hop (chip/card landing bounce) applied after easing. */
  bounce?: number;
  /** Spring stiffness/damping when easing === 'spring'. */
  spring?: { stiffness: number; damping: number };
  onDone?: () => void;
  done: boolean;
}

export function evaluateTrack(track: Track, time: number, out: AnimTransform): void {
  const local = clamp01((time - track.start) / Math.max(track.duration, 1e-6));
  let e: number;
  if (track.easing === 'spring') {
    // Normalized critically-damped-ish spring response, clamped to [0,1] envelope.
    const s = track.spring ?? { stiffness: 90, damping: 14 };
    const w = Math.sqrt(s.stiffness);
    const zeta = s.damping / (2 * w);
    const tSec = local * track.duration;
    if (zeta >= 1) {
      e = 1 - (1 + w * tSec) * Math.exp(-w * tSec);
    } else {
      const wd = w * Math.sqrt(1 - zeta * zeta);
      e = 1 - Math.exp(-zeta * w * tSec) * (Math.cos(wd * tSec) + ((zeta * w) / wd) * Math.sin(wd * tSec));
    }
    e = Math.max(0, Math.min(1.15, e));
    if (local >= 1) e = 1;
  } else {
    e = EASINGS[track.easing](local);
  }

  if (track.position) {
    const { from, to } = track.position;
    out.px = from[0] + (to[0] - from[0]) * e;
    out.pz = from[2] + (to[2] - from[2]) * e;
    let y = from[1] + (to[1] - from[1]) * e;
    const arc = track.position.arc ?? 0;
    if (arc > 0) y += arc * 4 * e * (1 - e);
    if (track.bounce && local > 0.8 && local < 1) {
      const b = (local - 0.8) / 0.2;
      y += track.bounce * Math.sin(b * Math.PI);
    }
    out.py = y;
  }
  if (track.rotY) out.rotY = track.rotY.from + (track.rotY.to - track.rotY.from) * e;
  if (track.rotX) out.rotX = track.rotX.from + (track.rotX.to - track.rotX.from) * e;
  if (track.scale) out.scale = track.scale.from + (track.scale.to - track.scale.from) * e;
  if (track.opacity) out.opacity = track.opacity.from + (track.opacity.to - track.opacity.from) * e;
}

export class Timeline {
  tracks: Track[] = [];
  time = 0;
  playing = false;
  private accumulator = 0;

  add(track: Track): Track {
    this.tracks.push(track);
    return track;
  }

  /** Total duration of the program (max track end), seconds. */
  get duration(): number {
    let end = 0;
    for (const t of this.tracks) end = Math.max(end, t.start + t.duration);
    return end;
  }

  get activeCount(): number {
    let n = 0;
    for (const t of this.tracks) if (!t.done && this.time >= t.start && this.time < t.start + t.duration) n++;
    return n;
  }

  /** Evaluate every track at absolute time `t` into its bound target. Pure — safe for seek/scrub. */
  evaluate(t: number): void {
    this.time = t;
    for (const track of this.tracks) {
      if (t < track.start) continue;
      const finished = t >= track.start + track.duration;
      evaluateTrack(track, t, track.target);
      if (finished && !track.done) {
        track.done = true;
        track.onDone?.();
      }
    }
  }

  /**
   * Advance by wall-clock delta using fixed substeps (SIM_HZ).
   * Returns the number of simulation substeps executed (for perf assertions).
   */
  advance(deltaSeconds: number): number {
    this.accumulator += Math.max(0, Math.min(deltaSeconds, 0.25));
    let steps = 0;
    while (this.accumulator >= SIM_DT) {
      this.time += SIM_DT;
      this.accumulator -= SIM_DT;
      steps++;
      if (steps > SIM_HZ) break; // hard cap: never spiral
    }
    if (steps > 0) this.evaluate(this.time);
    return steps;
  }

  seek(t: number): void {
    this.accumulator = 0;
    // Reset completion flags so onDone semantics stay consistent after scrubbing back.
    for (const track of this.tracks) if (t < track.start + track.duration) track.done = false;
    this.evaluate(t);
  }

  reset(): void {
    this.time = 0;
    this.accumulator = 0;
    for (const track of this.tracks) track.done = false;
  }

  clear(): void {
    this.tracks.length = 0;
    this.reset();
  }

  get finished(): boolean {
    return this.tracks.every((t) => this.time >= t.start + t.duration);
  }
}

/** Convenience track builders shared by scene programs. */
export function trackMove(
  target: AnimTransform,
  from: Vec3,
  to: Vec3,
  start: number,
  duration: number,
  opts: Partial<Track> = {},
): Track {
  setAnimPosition(target, from);
  return {
    target, start, duration, easing: 'easeOutCubic', done: false,
    position: { from, to, arc: opts.position?.arc ?? 0.06 },
    ...opts,
  };
}
