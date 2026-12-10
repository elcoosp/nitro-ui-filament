import type { RefAttributes } from 'react';
import { registerView, viewPropsSetters, type SharedViewProps } from 'nitro-ui-renderer';
import { FilamentCanvas } from '../FilamentCanvas.nitro';
import type { QualityTier } from '../core/types';

export interface FilamentCanvasProps extends Omit<SharedViewProps, 'children'>, RefAttributes<FilamentCanvas> {
  /** Quality tier forwarded to the native renderer ('ultra'|'high'|'medium'|'low'). */
  quality?: QualityTier;
  /** Felt color as unsigned 0xRRGGBBAA. */
  feltColor?: number;
  /** Serialized scene document (PokerSceneAnimator.toJSON()). Sent on state change only. */
  sceneJson?: string;
  /** Serialized animation program, e.g. {"kind":"deal"}. */
  programJson?: string;
  /** Auto-start the native render loop on mount. Defaults to true. */
  autoStart?: boolean;
}

declare module 'nitro-ui-renderer' {
  interface ViewDefinitionMap {
    FilamentCanvas: { view: FilamentCanvas; props: FilamentCanvasProps };
  }
}

const FilamentCanvasHost = registerView('FilamentCanvas', () => new FilamentCanvas(), {
  ...viewPropsSetters,
  quality(view, quality) {
    view.quality = quality ?? 'high';
  },
  feltColor(view, feltColor) {
    if (feltColor != null) view.feltColor = feltColor;
  },
  sceneJson(view, sceneJson) {
    if (sceneJson != null) view.setSceneJson(sceneJson);
  },
  programJson(view, programJson) {
    if (programJson != null) view.playProgramJson(programJson);
  },
  autoStart(view, autoStart) {
    if (autoStart === false) view.stop();
    else view.start();
  },
});

/**
 * Full-surface Google Filament canvas for NitroUI.
 *
 * Usage:
 *   const animator = usePokerSceneAnimator(tableState);
 *   <FilamentView sceneJson={animator.toJSON(QUALITY_PRESETS.high)} quality="high" layout={{ flex: 1 }} />
 *
 * The native view owns the render loop; JS only pushes scene JSON on state
 * changes and animation-program JSON on events. Frame stats are available
 * imperatively via the ref (`view.getStatsJson()`).
 */
export function FilamentView(props: FilamentCanvasProps) {
  const { quality = 'high', autoStart = true, ...rest } = props;
  return <FilamentCanvasHost {...rest} quality={quality} autoStart={autoStart} />;
}

export { FilamentCanvas };
