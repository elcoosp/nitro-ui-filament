import { useMemo } from 'react';
import { View } from 'nitro-ui-renderer';
import { FilamentView } from 'nitro-ui-filament/react';
import { PokerSceneAnimator, QUALITY_PRESETS, type TableSceneInput } from 'nitro-ui-filament';

/**
 * Minimal poker table screen: push scene JSON on state changes only.
 * The native Filament renderer runs deal/bet/reveal/collect natively
 * (programJson), so React re-renders never sit in the frame loop.
 */
export function PokerTableScreen({ table, program }: { table: TableSceneInput; program?: string }) {
  const animator = useMemo(() => new PokerSceneAnimator(table), [table]);
  const sceneJson = useMemo(() => animator.toJSON(QUALITY_PRESETS.high), [animator, table]);
  return (
    <View layout={{ flex: 1 }}>
      <FilamentView sceneJson={sceneJson} programJson={program} quality="high" layout={{ flex: 1 }} />
    </View>
  );
}
