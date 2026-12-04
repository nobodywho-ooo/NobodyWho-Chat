import { useEffect, useRef, useState } from 'react';

const DEFAULT_SHOW_DELAY = 500;
const DEFAULT_MIN_VISIBLE_DURATION = 1000;

interface DelayedVisibilityOptions {
  delay?: number;
  minDuration?: number;
}

/**
 * Debounces a transient indicator (spinner, loading toast): a state that ends
 * within `delay` never shows at all, and one that does show stays up for at
 * least `minDuration`, so it never flashes on screen for a few frames.
 */
export const useDelayedVisibility = (
  active: boolean,
  {
    delay = DEFAULT_SHOW_DELAY,
    minDuration = DEFAULT_MIN_VISIBLE_DURATION,
  }: DelayedVisibilityOptions = {},
) => {
  const [visible, setVisible] = useState(false);
  const shownAtRef = useRef(0);

  useEffect(() => {
    if (active === visible) {
      return;
    }

    if (active) {
      const timer = setTimeout(() => {
        shownAtRef.current = Date.now();
        setVisible(true);
      }, delay);
      return () => clearTimeout(timer);
    }

    const shownFor = Date.now() - shownAtRef.current;
    const timer = setTimeout(
      () => setVisible(false),
      Math.max(0, minDuration - shownFor),
    );

    return () => clearTimeout(timer);
  }, [active, visible, delay, minDuration]);

  return visible;
};
