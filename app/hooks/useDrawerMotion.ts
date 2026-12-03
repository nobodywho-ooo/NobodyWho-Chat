import { useEffect, useSyncExternalStore } from 'react';
import { Platform } from 'react-native';
import { useDrawerProgress } from 'expo-router/drawer';
import { useAnimatedReaction } from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';

type Side = 'left' | 'right';

// The drawer's spring settles within a hair of closed, never exactly on it.
const CLOSED_PROGRESS = 0.01;

// Whether any drawer is off its closed position — being swiped, animating, or
// open. Kept outside React context on purpose: the chat's markdown rows read
// it, and the coordination context changes on every keyboard move.
const moving = new Set<Side>();
let snapshot = false;
const listeners = new Set<() => void>();

const drawerMotionStore = {
  subscribe: (listener: () => void) => {
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  },
  getSnapshot: () => snapshot,
  set: (side: Side, isMoving: boolean) => {
    if (isMoving) {
      moving.add(side);
    } else {
      moving.delete(side);
    }

    if (snapshot !== moving.size > 0) {
      snapshot = moving.size > 0;
      listeners.forEach(listener => listener());
    }
  },
};

// Rendered inside a drawer's content (so useDrawerProgress resolves that
// drawer) to publish whether it has left its closed position. Skipped for a
// permanent sidebar, whose progress never reads closed.
export const useReportDrawerMotion = (side: Side, enabled = true) => {
  const progress = useDrawerProgress();

  useAnimatedReaction(
    () => enabled && progress.value > CLOSED_PROGRESS,
    (isMoving, previous) => {
      if (isMoving !== previous) {
        scheduleOnRN(drawerMotionStore.set, side, isMoving);
      }
    },
    [enabled, side],
  );

  useEffect(() => () => drawerMotionStore.set(side, false), [side]);
};

const subscribeNever = () => () => undefined;
const getFalse = () => false;

// Android only: the drawer pans start anywhere on screen, and a swipe that
// begins on a selectable TextView can leave its long-press pending — RNGH
// intercepts the move that crosses the touch slop, so the view never sees it
// and the long press fires mid-swipe, selecting a word under the opening drawer.
// Markdown rows turn selection off while a drawer is moving; setTextIsSelectable
// (false) also drops a selection that already started.
export const useIsDrawerMoving = () =>
  useSyncExternalStore(
    Platform.OS === 'android' ? drawerMotionStore.subscribe : subscribeNever,
    Platform.OS === 'android' ? drawerMotionStore.getSnapshot : getFalse,
  );
