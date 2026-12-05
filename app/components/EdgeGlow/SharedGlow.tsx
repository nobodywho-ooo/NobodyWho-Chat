import React, { createContext, use, useEffect, useMemo, useRef } from 'react';
import {
  Easing,
  useSharedValue,
  withTiming,
  type SharedValue,
} from 'react-native-reanimated';

const REVEAL_MS = 1000;
const HIDE_MS = 900;

export const GLOW_HIDE_MS = HIDE_MS;

export interface SharedGlow {
  /** The blobs' drift, so each tab's glow picks up where the other left off. */
  phase: SharedValue<number>;
  opacity: SharedValue<number>;
}

const SharedGlowContext = createContext<SharedGlow | null>(null);

// One glow for the screens under it (the chat and voice tabs): each draws its
// own, from the same drift and opacity, so switching between them is seamless.
export const SharedGlowProvider: React.FC<React.PropsWithChildren> = ({
  children,
}) => {
  const phase = useSharedValue(0);
  const opacity = useSharedValue(0);
  const glow = useMemo(() => ({ phase, opacity }), [phase, opacity]);

  return <SharedGlowContext value={glow}>{children}</SharedGlowContext>;
};

// The screen that's focused decides whether the glow shows. It fades in and
// out while the screen is on show, but a screen that comes into focus without
// it hides it at once: the other tab's glow never lingers over its content.
// Outside a provider, the screen gets a glow of its own.
export const useSharedGlow = (shown: boolean, focused: boolean): SharedGlow => {
  const shared = use(SharedGlowContext);
  const ownPhase = useSharedValue(0);
  const ownOpacity = useSharedValue(0);
  const own = useMemo(
    () => ({ phase: ownPhase, opacity: ownOpacity }),
    [ownPhase, ownOpacity],
  );
  const glow = shared ?? own;
  const wasFocused = useRef(false);

  useEffect(() => {
    const gainedFocus = focused && !wasFocused.current;
    wasFocused.current = focused;

    if (!focused) {
      return;
    }

    if (gainedFocus && !shown) {
      glow.opacity.set(0);
      return;
    }

    glow.opacity.set(
      withTiming(shown ? 1 : 0, {
        duration: shown ? REVEAL_MS : HIDE_MS,
        easing: Easing.inOut(Easing.quad),
      }),
    );
  }, [focused, shown, glow]);

  return glow;
};
