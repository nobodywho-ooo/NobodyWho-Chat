import { useEffect } from 'react';
import {
  Easing,
  cancelAnimation,
  useSharedValue,
  withTiming,
  type SharedValue,
} from 'react-native-reanimated';

const BLOOM_IN_MS = 600;
// Matches the tab scene's fade out, so the glow leaves with the screen.
const BLOOM_OUT_MS = 150;

// 0 → 1 each time the voice tab comes into focus: the glow blooms down from the
// top of the screen. Back to 0 as the tab leaves.
export const useFocusBloom = (focused: boolean): SharedValue<number> => {
  const progress = useSharedValue(0);

  useEffect(() => {
    cancelAnimation(progress);
    progress.set(
      focused
        ? withTiming(1, {
            duration: BLOOM_IN_MS,
            easing: Easing.out(Easing.cubic),
          })
        : withTiming(0, { duration: BLOOM_OUT_MS }),
    );
  }, [focused, progress]);

  return progress;
};
