import type { RGBA, SceneSeat, Vec3 } from './types';
import { rgba } from './types';

/**
 * Table geometry. Two coordinate systems, one source of truth:
 * - 3D world (meters, Y-up, Filament): elliptical table, seats around the rim.
 * - 2D overlay (percent of viewport): the canonical StackBluff positions used
 *   by the PWA `seatPositions.ts`, so NitroUI overlay badges align pixel-exactly
 *   with the web layout.
 */

export const MAX_SEATS = 9;

export interface TableDimensions {
  /** Felt radii in meters (x = width axis, z = depth axis). */
  feltRX: number;
  feltRZ: number;
  railWidth: number;
  tableHeight: number;
  cardW: number;
  cardH: number;
  cardThickness: number;
  chipRadius: number;
  chipHeight: number;
}

export const DEFAULT_DIMENSIONS: TableDimensions = {
  feltRX: 1.45,
  feltRZ: 0.78,
  railWidth: 0.16,
  tableHeight: 0.78,
  cardW: 0.063,
  cardH: 0.088,
  cardThickness: 0.0006,
  chipRadius: 0.0195,
  chipHeight: 0.0033,
};

export interface OverlayPosition {
  left: string;
  top: string;
  bottom?: string;
  transform: string;
}

/** Canonical desktop overlay seats (ported verbatim from StackBluff PWA seatPositions.ts). */
export const DESKTOP_OVERLAY_POSITIONS: OverlayPosition[] = [
  { left: '50%', top: '82%', transform: 'translate(-50%, -50%)' },
  { left: '92%', top: '72%', transform: 'translate(-50%, -50%)' },
  { left: '92%', top: '50%', transform: 'translate(-50%, -50%)' },
  { left: '92%', top: '28%', transform: 'translate(-50%, -50%)' },
  { left: '72%', top: '15%', transform: 'translate(-50%, -50%)' },
  { left: '28%', top: '15%', transform: 'translate(-50%, -50%)' },
  { left: '8%', top: '28%', transform: 'translate(-50%, -50%)' },
  { left: '8%', top: '50%', transform: 'translate(-50%, -50%)' },
  { left: '8%', top: '72%', transform: 'translate(-50%, -50%)' },
];

/** Canonical mobile overlay seats (ported from PWA getMobilePositions). Hero flush at bottom. */
export function mobileOverlayPositions(): OverlayPosition[] {
  const tops = [10, 30, 50, 70];
  const right = tops.map((t) => ({ left: '91%', top: `${t}%`, transform: 'translate(-50%, -50%)' }));
  const left = tops.map((t) => ({ left: '9%', top: `${t}%`, transform: 'translate(-50%, -50%)' }));
  return [
    { left: '50%', top: 'auto', bottom: '10px', transform: 'translate(-50%, -50%)' },
    right[3]!,
    right[2]!,
    right[1]!,
    right[0]!,
    left[0]!,
    left[1]!,
    left[2]!,
    left[3]!,
  ];
}

export const POT_OVERLAY_DESKTOP: OverlayPosition = { left: '50%', top: '10%', transform: 'translate(-50%, -50%)' };
export const POT_OVERLAY_MOBILE: OverlayPosition = { left: '50%', top: '14%', transform: 'translate(-50%, -50%)' };

/** Relative seat index with the hero rotated to slot 0 (same math as the PWA). */
export function getPositionIndex(seatIndex: number, heroSeat: number): number {
  return (((seatIndex - heroSeat) % MAX_SEATS) + MAX_SEATS) % MAX_SEATS;
}

/**
 * 3D seat anchor on the ellipse. Hero (relative index 0) sits at the near
 * edge (positive Z, closest to camera), opponents wrap clockwise.
 */
export function seatAnchor3D(
  seat: number,
  heroSeat: number,
  dims: TableDimensions = DEFAULT_DIMENSIONS,
): { position: Vec3; rotY: number; relativeIndex: number } {
  const rel = getPositionIndex(seat, heroSeat);
  // rel 0 = near-center (angle PI/2 in XZ where x=cos, z=sin -> +Z toward camera)
  const angle = Math.PI / 2 - (rel * 2 * Math.PI) / MAX_SEATS;
  const rx = dims.feltRX + dims.railWidth * 0.55;
  const rz = dims.feltRZ + dims.railWidth * 0.55;
  const x = Math.cos(angle) * rx;
  const z = Math.sin(angle) * rz;
  // Facing the table center from the seat.
  const rotY = Math.atan2(-x, -z);
  return { position: [x, dims.tableHeight, z] as Vec3, rotY, relativeIndex: rel };
}

/** Where a seat's hole cards rest (in front of the seat, on the felt). */
export function seatCardOrigin3D(
  seat: number,
  heroSeat: number,
  dims: TableDimensions = DEFAULT_DIMENSIONS,
): { position: Vec3; rotY: number } {
  const anchor = seatAnchor3D(seat, heroSeat, dims);
  const inward = 0.24;
  const [x, y, z] = anchor.position;
  const len = Math.hypot(x, z) || 1;
  return {
    position: [x - (x / len) * inward, y + 0.002, z - (z / len) * inward] as Vec3,
    rotY: anchor.rotY,
  };
}

/** Community card slot i (0..4) along the table center line. */
export function communitySlot3D(
  index: number,
  dims: TableDimensions = DEFAULT_DIMENSIONS,
): { position: Vec3; rotY: number } {
  const spacing = dims.cardW + 0.018;
  const x = (index - 2) * spacing;
  return { position: [x, dims.tableHeight + 0.002, 0.02] as Vec3, rotY: 0 };
}

export function potPosition3D(dims: TableDimensions = DEFAULT_DIMENSIONS): Vec3 {
  return [0, dims.tableHeight + 0.002, -0.22];
}

export function deckPosition3D(dims: TableDimensions = DEFAULT_DIMENSIONS): Vec3 {
  return [dims.feltRX * 0.62, dims.tableHeight + 0.01, -dims.feltRZ * 0.45];
}

/** Dealer button sits in front of the dealer seat. */
export function dealerButton3D(
  dealerSeat: number,
  heroSeat: number,
  dims: TableDimensions = DEFAULT_DIMENSIONS,
): Vec3 {
  const origin = seatCardOrigin3D(dealerSeat, heroSeat, dims);
  return [origin.position[0] + 0.09, origin.position[1], origin.position[2]] as Vec3;
}

export const CHIP_DENOMINATIONS = [1000, 500, 100, 25, 5, 1] as const;

export const CHIP_COLORS: Record<number, RGBA> = {
  1000: rgba(255, 193, 7),
  500: rgba(58, 58, 62),
  100: rgba(26, 26, 28),
  25: rgba(76, 175, 80),
  5: rgba(229, 57, 53),
  1: rgba(66, 133, 244),
};

/** Greedy chip decomposition, largest first. Returns one entry per physical chip. */
export function decomposeChips(amount: number, maxChips: number): number[] {
  if (!Number.isFinite(amount) || amount <= 0 || maxChips <= 0) return [];
  let remaining = Math.floor(amount);
  const chips: number[] = [];
  for (const denom of CHIP_DENOMINATIONS) {
    while (remaining >= denom && chips.length < maxChips) {
      chips.push(denom);
      remaining -= denom;
    }
    if (chips.length >= maxChips) break;
  }
  return chips;
}

/** Visual stack height for `count` chips of standard thickness. */
export function chipStackHeight(count: number, dims: TableDimensions = DEFAULT_DIMENSIONS): number {
  return count * dims.chipHeight;
}

/** Cards resting in front of a seat: two slots fanned by a few degrees. */
export function seatCardSlot(
  seat: number,
  heroSeat: number,
  cardIndex: number,
  dims: TableDimensions = DEFAULT_DIMENSIONS,
): { position: Vec3; rotY: number } {
  const origin = seatCardOrigin3D(seat, heroSeat, dims);
  const offset = (cardIndex - 0.5) * (dims.cardW + 0.008);
  const cos = Math.cos(origin.rotY);
  const sin = Math.sin(origin.rotY);
  return {
    position: [
      origin.position[0] + cos * offset,
      origin.position[1] + cardIndex * dims.cardThickness * 1.5,
      origin.position[2] - sin * offset,
    ] as Vec3,
    rotY: origin.rotY + (cardIndex - 0.5) * 0.1,
  };
}

export function isSeatActive(seat: SceneSeat | undefined): boolean {
  return !!seat && !seat.folded && !seat.sittingOut;
}
