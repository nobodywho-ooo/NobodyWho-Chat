import React, { createContext, use, useEffect, useState } from 'react';
import { useIsFocused } from 'expo-router';

type GlassEffect = 'regular' | 'clear';

// Whether the liquid glass below may show. Off, every LiquidGlassView that
// reads it (through useGlassEffect) drops its effect to 'none'.
const GlassVisibleContext = createContext(true);

// Glass applied while its screen can't be seen never renders once the screen
// is back — @callstack/liquid-glass sets the effect as soon as the view is laid
// out in a window, and a hidden tab (display: none, or detached from the window
// then re-attached) still lays out. Changing `effect` makes the view set the
// glass up again, so the provider turns it off while its screen is out of
// focus and on again one frame after the screen is back on screen — or, for a
// screen that fades in, once the fade is over (`delay`).
export const GlassVisibleOnFocus: React.FC<{
  delay?: number;
  children: React.ReactNode;
}> = ({ delay = 0, children }) => {
  const isFocused = useIsFocused();
  const [isVisible, setVisible] = useState(isFocused);

  useEffect(() => {
    if (!isFocused) {
      setVisible(false);
      return;
    }

    if (delay > 0) {
      const timeout = setTimeout(() => setVisible(true), delay);
      return () => clearTimeout(timeout);
    }

    const frame = requestAnimationFrame(() => setVisible(true));
    return () => cancelAnimationFrame(frame);
  }, [isFocused, delay]);

  return (
    <GlassVisibleContext value={isVisible}>{children}</GlassVisibleContext>
  );
};

export const useGlassEffect = <T extends GlassEffect>(
  effect: T = 'regular' as T,
): T | 'none' => (use(GlassVisibleContext) ? effect : 'none');
