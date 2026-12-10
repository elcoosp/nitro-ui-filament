/**
 * Core scene types for nitro-ui-filament.
 *
 * The scene description is renderer-agnostic: the native Google Filament
 * renderer, the TypeScript fallback renderer and the Canvas2D painter all
 * consume the exact same `SceneDescription` + draw lists derived from it.
 */

export type Suit = 's' | 'h' | 'd' | 'c';
export type Rank = 'A' | 'K' | 'Q' | 'J' | 'T' | '9' | '8' | '7' | '6' | '5' | '4' | '3' | '2';

export interface CardRef {
  rank: Rank;
  suit: Suit;
}

export type Vec3 = [number, number, number];

/** sRGB color as 0xRRGGBBAA integer (alpha defaults to FF when omitted by callers via rgba()). */
export type RGBA = number;

export function rgba(r: number, g: number, b: number, a = 255): RGBA {
  return (((r & 0xff) << 24) | ((g & 0xff) << 16) | ((b & 0xff) << 8) | (a & 0xff)) >>> 0;
}

export function withAlpha(color: RGBA, a: number): RGBA {
  return ((color & 0xffffff00) | (Math.max(0, Math.min(255, Math.round(a * 255))) & 0xff)) >>> 0;
}

export type QualityTier = 'ultra' | 'high' | 'medium' | 'low';

export interface QualityPreset {
  tier: QualityTier;
  /** Cap on device pixel ratio used by the surface. */
  pixelRatioCap: number;
  /** Shadow map resolution; 0 disables shadow maps. */
  shadowMapSize: number;
  /** Maximum chip instances rendered per stack/pot. */
  maxChipsPerStack: number;
  /** Ambient particle count (dust motes over the felt). */
  particleCount: number;
  /** Anisotropy for felt/card textures. */
  anisotropy: number;
  /** Target frame budget enforced by the auto-degrader, in milliseconds. */
  frameBudgetMs: number;
}

export const QUALITY_PRESETS: Record<QualityTier, QualityPreset> = {
  ultra: { tier: 'ultra', pixelRatioCap: 3, shadowMapSize: 2048, maxChipsPerStack: 24, particleCount: 120, anisotropy: 16, frameBudgetMs: 8.3 },
  high: { tier: 'high', pixelRatioCap: 2, shadowMapSize: 1024, maxChipsPerStack: 16, particleCount: 60, anisotropy: 8, frameBudgetMs: 16.7 },
  medium: { tier: 'medium', pixelRatioCap: 1.5, shadowMapSize: 512, maxChipsPerStack: 10, particleCount: 24, anisotropy: 4, frameBudgetMs: 16.7 },
  low: { tier: 'low', pixelRatioCap: 1, shadowMapSize: 0, maxChipsPerStack: 6, particleCount: 0, anisotropy: 1, frameBudgetMs: 33.4 },
};

export const QUALITY_ORDER: QualityTier[] = ['ultra', 'high', 'medium', 'low'];

/** Minimal, framework-agnostic poker table input. Mirrors the canonical StackBluff TableState shape. */
export interface SceneSeat {
  seat: number;
  stack: number;
  currentBet: number;
  holeCards?: CardRef[];
  folded?: boolean;
  allIn?: boolean;
  sittingOut?: boolean;
  isWinner?: boolean;
  isShowdownRevealed?: boolean;
  winningCards?: CardRef[];
}

export interface TableSceneInput {
  seatCount: number;
  heroSeat: number;
  seats: SceneSeat[];
  communityCards: CardRef[];
  /** Hero hole cards; when present they take precedence over seats[heroSeat].holeCards. */
  heroHoleCards?: CardRef[] | null;
  pot: number;
  sidePots?: number[];
  street?: string;
  /** Felt color 0xRRGGBBAA. Defaults to casino green. */
  feltColor?: RGBA;
  /** Rail/leather color 0xRRGGBBAA. */
  railColor?: RGBA;
  /** Cards that made the winning hand (highlighted at showdown). */
  winningCards?: CardRef[];
  currentTurnSeat?: number | null;
}

export type PrimitiveKind = 'felt' | 'rail' | 'card' | 'chip' | 'deck' | 'shadow-blob' | 'particle' | 'seat-marker';

/**
 * One instanced draw. Transforms are TRS with Y-up world (Filament convention):
 * position in meters, rotY in radians, uniform scale.
 */
export interface DrawCommand {
  kind: PrimitiveKind;
  position: Vec3;
  rotY: number;
  /** Extra pitch for card flips/deals (radians). */
  rotX: number;
  scale: number;
  color: RGBA;
  opacity: number;
  card?: CardRef;
  /** Face-up cards show their face; face-down show the card back. */
  faceUp: boolean;
  /** True when this card is part of the winning hand. */
  highlighted: boolean;
  chipDenom?: number;
  /** Group key: the native renderer batches by kind+material, so groups = draw calls. */
  group: string;
}

export interface SceneDescription {
  /** Static table geometry (felt, rail, seat markers) — rebuilt only when layout inputs change. */
  staticDraws: DrawCommand[];
  feltColor: RGBA;
  railColor: RGBA;
  camera: {
    position: Vec3;
    lookAt: Vec3;
    fovDegrees: number;
    near: number;
    far: number;
  };
  /** Lights shared by every renderer (native Filament lights mirror these values). */
  lights: {
    key: { direction: Vec3; intensity: number; color: RGBA };
    fill: { direction: Vec3; intensity: number; color: RGBA };
    ambientIntensity: number;
  };
}

export interface FrameStats {
  frameTimeMs: number;
  drawCalls: number;
  instances: number;
  triangles: number;
  tier: QualityTier;
}

/** Triangle counts per primitive kind (low-poly authored meshes, instanced). */
export const TRIANGLES_PER_INSTANCE: Record<PrimitiveKind, number> = {
  felt: 64,
  rail: 128,
  card: 12,
  chip: 48,
  deck: 12,
  'shadow-blob': 2,
  particle: 2,
  'seat-marker': 8,
};
