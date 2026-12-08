import React, {
  ReactNode,
  useCallback,
  useEffect,
  useEffectEvent,
  useMemo,
  useState,
} from 'react';
import { AppState, View, useWindowDimensions } from 'react-native';
import LinearGradient from 'react-native-linear-gradient';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  ModalBottomSheet,
  type ModalDetent,
} from '@swmansion/react-native-bottom-sheet';
import { isIOS } from 'helpers';
import { useIsHalfFolded, useIsSplitWindow, useStyled } from 'hooks';
import { Spacings } from 'style';

import {
  FLOATING_MARGIN,
  FLOATING_MAX_WIDTH,
  STANDARD_MAX_WIDTH,
  sheetLayout,
} from './sheetLayout';
import styles from './Sheet.styles';

export type SheetVariant = 'floating' | 'standard';
export type SheetHeight = 'content' | `${number}%`;

interface SheetProps {
  visible: boolean;
  onClose: () => void;
  closeLabel: string;
  variant?: SheetVariant;
  height?: SheetHeight;
  children: ReactNode;
  testID?: string;
}

const MIN_TOP_INSET = 56;
const SCRIM_COLOR = 'rgba(0, 0, 0, 0.4)';
const BOTTOM_FADE_HEIGHT = Spacings.xxl;
const CLOSED = 0;
const OPEN = 1;

// A sheet closed while the app is in the background can lose its close animation
const useResetKeyOnForeground = (visible: boolean) => {
  const [key, setKey] = useState(0);

  const onAppStateChange = useEffectEvent(
    (isActive: boolean, wasActive: boolean) => {
      if (isActive && !wasActive && !visible) {
        setKey(current => current + 1);
      }
    },
  );

  useEffect(() => {
    let wasActive = AppState.currentState === 'active';

    const subscription = AppState.addEventListener('change', state => {
      const isActive = state === 'active';
      onAppStateChange(isActive, wasActive);
      wasActive = isActive;
    });
    return () => subscription.remove();
  }, []);

  return key;
};

export const Sheet: React.FC<SheetProps> = ({
  visible,
  onClose,
  closeLabel,
  variant = 'floating',
  height = 'content',
  children,
  testID,
}) => {
  const { colors } = useStyled();
  const insets = useSafeAreaInsets();
  const isHalfFolded = useIsHalfFolded();
  const isSplitWindow = useIsSplitWindow();
  const { width: windowWidth, height: windowHeight } = useWindowDimensions();
  const isFloating = variant === 'floating';
  const resetKey = useResetKeyOnForeground(visible);

  const { left, right, maxWidth, placement } = sheetLayout({
    margin: isFloating ? FLOATING_MARGIN : 0,
    cardMaxWidth: isFloating ? FLOATING_MAX_WIDTH : STANDARD_MAX_WIDTH,
    windowWidth,
    windowHeight,
    insetLeft: insets.left,
    insetRight: insets.right,
    isHalfFolded,
    isSplitWindow,
  });
  const floatingBottom = isIOS
    ? FLOATING_MARGIN
    : Math.max(insets.bottom, FLOATING_MARGIN);
  const bottom = isFloating ? floatingBottom : 0;

  const detents = useMemo<ModalDetent[]>(
    () => [
      CLOSED,
      { value: height, insets: { left, right, bottom } },
      ...(isFloating
        ? []
        : [{ value: '100%' as const, insets: { left, right } }]),
    ],
    [height, left, right, bottom, isFloating],
  );

  // Dragging the sheet down, tapping the scrim and Android's back gesture all
  // land on the closed detent.
  const handleIndexChange = useCallback(
    (index: number) => {
      if (index === CLOSED) {
        onClose();
      }
    },
    [onClose],
  );

  return (
    <ModalBottomSheet
      key={resetKey}
      windowOverlay
      lazy
      index={visible ? OPEN : CLOSED}
      detents={detents}
      onIndexChange={handleIndexChange}
      maxWidth={maxWidth}
      placement={placement}
      topInset={Math.max(insets.top, MIN_TOP_INSET)}
      scrimColor={SCRIM_COLOR}
      scrimAccessibilityLabel={closeLabel}
      surface={
        <View style={[styles.surface, { backgroundColor: colors.surface }]} />
      }
      surfaceStyle={
        isFloating ? styles.floatingSurface : styles.standardSurface
      }
    >
      <View
        style={height === 'content' ? styles.shrink : styles.fill}
        testID={testID}
      >
        {!isFloating && (
          <View style={[styles.grabber, { backgroundColor: colors.border }]} />
        )}
        {children}
        {height !== 'content' && (
          <LinearGradient
            pointerEvents="none"
            colors={[`${colors.surface}00`, colors.surface]}
            style={[
              styles.bottomFade,
              { height: BOTTOM_FADE_HEIGHT + (isFloating ? 0 : insets.bottom) },
            ]}
          />
        )}
      </View>
    </ModalBottomSheet>
  );
};

// Bottom padding for a standard sheet's scroll content
export const useSheetBottomClearance = () => {
  const insets = useSafeAreaInsets();
  return BOTTOM_FADE_HEIGHT + insets.bottom;
};
