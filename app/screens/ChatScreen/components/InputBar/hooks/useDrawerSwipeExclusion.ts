import { useCallback, useEffect, useRef } from 'react';
import { type LayoutChangeEvent } from 'react-native';
import { useIsFocused } from 'expo-router';
import { useDrawerCoordination } from 'navigation';

// The bar's outer container holds everything it can grow to — the message
// starters, the attach options, the field itself — and it's pinned to the
// bottom of the screen (the keyboard inset, and the tab bar floating under it,
// arrive as its padding), so its height is exactly the strip the drawer swipe
// has to ignore. See DrawerCoordination. Returns the container's onLayout.
//
// Only while the chat is the tab on screen: the voice tab has no input bar.
export const useDrawerSwipeExclusion = () => {
  const { reportSwipeExclusion } = useDrawerCoordination();
  const isFocused = useIsFocused();
  const isFocusedRef = useRef(isFocused);
  isFocusedRef.current = isFocused;
  const heightRef = useRef(0);

  useEffect(() => {
    reportSwipeExclusion(isFocused ? heightRef.current : 0);
  }, [reportSwipeExclusion, isFocused]);

  useEffect(() => () => reportSwipeExclusion(0), [reportSwipeExclusion]);

  return useCallback(
    ({ nativeEvent }: LayoutChangeEvent) => {
      heightRef.current = nativeEvent.layout.height;
      if (isFocusedRef.current) {
        reportSwipeExclusion(nativeEvent.layout.height);
      }
    },
    [reportSwipeExclusion],
  );
};
