import type { DrawCommand, RGBA, SceneDescription } from './types';

function css(color: RGBA, opacity: number): string {
  const a = ((color & 0xff) / 255) * opacity;
  const r = (color >>> 24) & 0xff;
  const g = (color >>> 16) & 0xff;
  const b = (color >>> 8) & 0xff;
  return `rgba(${r},${g},${b},${a.toFixed(3)})`;
}

interface CanvasLike {
  width: number;
  height: number;
  getContext(kind: '2d'): Canvas2DLike | null;
}

interface Canvas2DLike {
  fillStyle: string | CanvasGradient;
  strokeStyle: string;
  lineWidth: number;
  font: string;
  textAlign: string;
  textBaseline: string;
  clearRect(x: number, y: number, w: number, h: number): void;
  save(): void;
  restore(): void;
  translate(x: number, y: number): void;
  rotate(radians: number): void;
  scale(x: number, y: number): void;
  fillRect(x: number, y: number, w: number, h: number): void;
  strokeRect(x: number, y: number, w: number, h: number): void;
  beginPath(): void;
  ellipse(x: number, y: number, rx: number, ry: number, rotation: number, start: number, end: number): void;
  fill(): void;
  stroke(): void;
  fillText(text: string, x: number, y: number): void;
  createRadialGradient(x0: number, y0: number, r0: number, x1: number, y1: number, r1: number): CanvasGradient;
}

interface CanvasGradient {
  addColorStop(offset: number, color: string): void;
}

/**
 * Minimal Canvas2D painter for the fallback draw list.
 *
 * Projects the 3D world with the scene camera (simple perspective divide),
 * draws felt as an ellipse, cards as rounded rectangles (face or back),
 * chips as stacked ellipses. This is a preview/test surface — the shipping
 * mobile renderer is native Filament. It exists so the same scene can be
 * smoke-rendered in a browser or a headless test without a GPU.
 */
export class Canvas2DPainter {
  private canvas: CanvasLike;
  private ctx: Canvas2DLike;

  constructor(canvas: CanvasLike) {
    this.canvas = canvas;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Canvas2DPainter: 2d context unavailable');
    this.ctx = ctx;
  }

  paint(description: SceneDescription, draws: DrawCommand[]): void {
    const { ctx } = this;
    const w = this.canvas.width;
    const h = this.canvas.height;
    ctx.clearRect(0, 0, w, h);

    const cam = description.camera;
    const focal = h / (2 * Math.tan(((cam.fovDegrees * Math.PI) / 180) / 2));
    const project = (x: number, y: number, z: number): [number, number, number] => {
      const dz = Math.max(0.05, cam.position[2] - z);
      const s = focal / dz;
      return [w / 2 + (x - cam.position[0]) * s, h / 2 - (y - cam.lookAt[1]) * s + (cam.position[1] - y) * s * 0.28, s];
    };

    // Felt + rail from static draws.
    for (const d of description.staticDraws) {
      if (d.kind !== 'felt' && d.kind !== 'rail') continue;
      const [cx, cy] = project(d.position[0], d.position[1], d.position[2]);
      const rxScale = d.kind === 'felt' ? 1 : 1.14;
      const grad = ctx.createRadialGradient(cx, cy, 10, cx, cy, w * 0.55 * rxScale);
      grad.addColorStop(0, css(d.color, 1));
      grad.addColorStop(1, css(d.color, 0.72));
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.ellipse(cx, cy, w * 0.46 * rxScale, h * 0.3 * rxScale, 0, 0, Math.PI * 2);
      ctx.fill();
    }

    for (const d of draws) {
      const [x, y, s] = project(d.position[0], d.position[1], d.position[2]);
      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(d.rotY);
      if (d.kind === 'card') {
        const cw = 0.063 * s * d.scale;
        const ch = 0.088 * s * d.scale;
        if (d.faceUp && d.card) {
          ctx.fillStyle = d.highlighted ? '#fff7d6' : '#ffffff';
          ctx.fillRect(-cw / 2, -ch / 2, cw, ch);
          ctx.strokeStyle = d.highlighted ? '#e6a817' : '#b9bec9';
          ctx.lineWidth = Math.max(1, 0.002 * s);
          ctx.strokeRect(-cw / 2, -ch / 2, cw, ch);
          const red = d.card.suit === 'h' || d.card.suit === 'd';
          ctx.fillStyle = red ? '#d32f2f' : '#17203a';
          ctx.font = `bold ${Math.max(9, ch * 0.26)}px sans-serif`;
          ctx.textAlign = 'left';
          ctx.textBaseline = 'top';
          ctx.fillText(`${d.card.rank}${d.card.suit}`, -cw / 2 + cw * 0.08, -ch / 2 + ch * 0.06);
        } else {
          ctx.fillStyle = css(d.color === 0xffffffff ? 0x7a1620ff : d.color, d.opacity);
          ctx.fillRect(-cw / 2, -ch / 2, cw, ch);
          ctx.strokeStyle = 'rgba(255,255,255,0.5)';
          ctx.strokeRect(-cw / 2 + 2, -ch / 2 + 2, cw - 4, ch - 4);
        }
      } else if (d.kind === 'chip') {
        const r = 0.0195 * s * d.scale;
        ctx.fillStyle = css(d.color, d.opacity);
        ctx.beginPath();
        ctx.ellipse(0, 0, r, r * 0.42, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = 'rgba(255,255,255,0.65)';
        ctx.lineWidth = Math.max(1, 0.0012 * s);
        ctx.stroke();
      } else if (d.kind === 'particle') {
        ctx.fillStyle = css(d.color, d.opacity);
        ctx.beginPath();
        ctx.ellipse(0, 0, 0.004 * s, 0.004 * s, 0, 0, Math.PI * 2);
        ctx.fill();
      } else if (d.kind === 'deck') {
        const cw = 0.063 * s;
        const ch = 0.088 * s;
        ctx.fillStyle = '#781218';
        ctx.fillRect(-cw / 2, -ch / 2 - 0.012 * s, cw, ch);
      }
      ctx.restore();
    }
  }
}
