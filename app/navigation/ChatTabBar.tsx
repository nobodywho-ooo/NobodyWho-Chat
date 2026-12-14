import React, {
  use,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import {
  Pressable,
  StyleSheet,
  View,
  type AccessibilityActionEvent,
  type LayoutChangeEvent,
} from 'react-native';
import { useTranslation } from 'react-i18next';
import { useIsFocused } from 'expo-router';
import {
  GestureDetector,
  useLongPressGesture,
  usePanGesture,
  useSimultaneousGestures,
  type LongPressGestureConfig,
  type PanGestureConfig,
} from 'react-native-gesture-handler';
import Animated, {
  useAnimatedReaction,
  useAnimatedStyle,
  useSharedValue,
  withSpring,
  withTiming,
} from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';
import {
  BottomTabBarHeightCallbackContext,
  type BottomTabBarProps,
} from 'expo-router/tabs';
import { PlatformIcon, Text } from 'components';
import { setAppState } from 'database';
import { haptics } from 'helpers';
import { useStableCallback, useStyled } from 'hooks';
import { Spacings } from 'style';
import type { AndroidIconName, Conversation, IosIconName } from 'types';
import { ChatTabMenu, type ChatTabMenuAnchor } from './ChatTabMenu';
import { useDrawerCoordination } from './DrawerCoordination';

const ICON_SIZE = 24;
const TAB_WIDTH = 64;
const TAB_HEIGHT = 28;
// The pill behind the selected tab overhangs the row this much above and
// below.
const PILL_OVERHANG = Spacings.sm;
const TOOLTIP_WIDTH = 200;
// A short hold lifts the tab, ready to slide; a long one opens the chat menu.
const HOLD_MS = 200;
const MENU_MS = 500;
// Movement that makes a touch a slide between tabs.
const DRAG_SLOP = 10;
const PILL_SPRING = { damping: 20, stiffness: 300, mass: 0.6 };
const LIFT_MS = 150;

// The tab whose long press opens the recent-conversations menu.
const CHAT_ROUTE = 'index';

interface TabIcon {
  ios: IosIconName;
  android: AndroidIconName;
  labelKey: string;
}

// Keyed by the tab's route name under app/routes/(drawers)/(main)/(chat)/(tabs).
const TAB_ICONS: Record<string, TabIcon> = {
  index: {
    ios: 'bubble.left.fill',
    android: 'chat_bubble',
    labelKey: 'navigation.tabs.chat',
  },
  voice: {
    ios: 'waveform',
    android: 'graphic_eq',
    labelKey: 'screens.voiceAssistant.title',
  },
};

export const ChatTabBar: React.FC<BottomTabBarProps> = ({
  state,
  emitter,
  navigateToTab,
  insets,
}) => {
  const { t } = useTranslation();
  const { colors } = useStyled();
  const reportHeight = use(BottomTabBarHeightCallbackContext);
  const rowRef = useRef<React.ComponentRef<typeof View>>(null);

  // The tabs drawn, left to right: a position in the row maps to one of these.
  const tabs = state.routes.flatMap((route, index) => {
    const icon = TAB_ICONS[route.name];
    return icon ? [{ route, index, icon }] : [];
  });
  const tabCount = tabs.length;
  const chatPosition = tabs.findIndex(({ route }) => route.name === CHAT_ROUTE);
  const focusedPosition = Math.max(
    0,
    tabs.findIndex(({ index }) => index === state.index),
  );

  // The bar's height is also kept off-limits to the drawer swipes, as sliding
  // along it moves between tabs — only while the tabs are on screen.
  const { reportTabBarExclusion } = useDrawerCoordination();
  const isFocused = useIsFocused();
  const heightRef = useRef(0);

  useEffect(() => {
    reportTabBarExclusion(isFocused ? heightRef.current : 0);
    return () => reportTabBarExclusion(0);
  }, [reportTabBarExclusion, isFocused]);

  const handleLayout = useCallback(
    ({ nativeEvent }: LayoutChangeEvent) => {
      heightRef.current = nativeEvent.layout.height;
      reportHeight?.(nativeEvent.layout.height);
      if (isFocused) {
        reportTabBarExclusion(nativeEvent.layout.height);
      }
    },
    [reportHeight, reportTabBarExclusion, isFocused],
  );

  const selectTab = useStableCallback((position: number) => {
    const tab = tabs[position];

    if (!tab) {
      return;
    }

    const event = emitter.emit({
      type: 'tabPress',
      target: tab.route.key,
      canPreventDefault: true,
    });

    if (tab.index !== state.index && !event.defaultPrevented) {
      haptics.selection();
      navigateToTab(tab.route.key);
    }
  });

  // --- Recent-conversations menu -------------------------------------------

  const [menuVisible, setMenuVisible] = useState(false);
  // Kept once the menu closes, so the card stays in place while it fades out.
  const [menuAnchor, setMenuAnchor] = useState<ChatTabMenuAnchor>();

  // From the row's window position: the gesture knows it as it ends, a screen
  // reader's action has to measure.
  const openMenu = useCallback(
    (position: number, rowX: number, rowY: number) => {
      setMenuAnchor({
        x: rowX + position * TAB_WIDTH,
        y: rowY,
        width: TAB_WIDTH,
      });
      setMenuVisible(true);
    },
    [],
  );

  const measureAndOpenMenu = useCallback(
    (position: number) =>
      rowRef.current?.measureInWindow((x, y) => openMenu(position, x, y)),
    [openMenu],
  );

  const closeMenu = useCallback(() => setMenuVisible(false), []);

  const showChat = useStableCallback(() => {
    const tab = tabs[chatPosition];

    if (tab && tab.index !== state.index) {
      navigateToTab(tab.route.key);
    }
  });

  const handleOpenConversation = useStableCallback(
    (conversation: Conversation) => {
      closeMenu();
      setAppState({
        modelIdInUse: conversation.modelId,
        conversationIdInUse: conversation.id,
      });
      showChat();
    },
  );

  const handleNewChat = useStableCallback(() => {
    closeMenu();
    setAppState({ conversationIdInUse: undefined });
    showChat();
  });

  // --- Gestures ------------------------------------------------------------
  //
  // Sliding along the row, or a short hold first, lifts the tab under the
  // finger (its name shows over the pill) and moves between tabs as the finger
  // goes, switching to each one on the way. A short hold let go in place
  // selects that tab, like a tap. A long hold on the chat tab opens its menu.
  // A plain tap never lifts anything: the Pressables below handle it.
  //
  // Three gestures recognised together: the pan for the slide, a short long
  // press for the lift, a long one for the menu. Both presses give up once the
  // finger moves, which is where the pan takes over.

  const [liftedPosition, setLiftedPosition] = useState<number>();
  const lift = useSharedValue(0);
  const pillX = useSharedValue(focusedPosition * TAB_WIDTH);
  // The tab on screen, and the one held under the finger (-1: none). The pill
  // sits under the held tab while there is one, under the tab on screen
  // otherwise.
  const focusedSlot = useSharedValue(focusedPosition);
  const heldSlot = useSharedValue(-1);
  const startSlot = useSharedValue(-1);
  const isDragging = useSharedValue(false);
  const isMenuOpen = useSharedValue(false);

  useEffect(() => {
    focusedSlot.set(focusedPosition);
  }, [focusedSlot, focusedPosition]);

  useAnimatedReaction(
    () => {
      const held = heldSlot.get();
      return held >= 0 ? held : focusedSlot.get();
    },
    (slot, previous) => {
      if (previous !== null && slot !== previous) {
        pillX.set(withSpring(slot * TAB_WIDTH, PILL_SPRING));
      }
    },
  );

  const handleLift = useCallback((position: number) => {
    haptics.light();
    setLiftedPosition(position);
  }, []);

  const handleHover = useStableCallback((position: number) => {
    setLiftedPosition(position);
    selectTab(position);
  });

  const handleLongPress = useStableCallback(
    (position: number, rowX: number, rowY: number) => {
      haptics.medium();
      openMenu(position, rowX, rowY);
    },
  );

  // Memoized: a new config object would be sent to the native handler on
  // every render, and the bar re-renders mid-gesture (the tab it switches to,
  // the label it shows). Out of the gesture hook calls the worklets plugin no
  // longer spots the callbacks, hence the explicit directives.
  const gestureConfigs = useMemo(() => {
    const slotAt = (x: number) => {
      'worklet';
      return Math.min(tabCount - 1, Math.max(0, Math.floor(x / TAB_WIDTH)));
    };

    const raise = (slot: number) => {
      'worklet';
      if (heldSlot.get() < 0) {
        lift.set(withTiming(1, { duration: LIFT_MS }));
        scheduleOnRN(handleLift, slot);
      }
      heldSlot.set(slot);
    };

    const pan: PanGestureConfig = {
      activeOffsetX: [-DRAG_SLOP, DRAG_SLOP],
      hitSlop: Spacings.sm,
      onBegin: event => {
        'worklet';
        startSlot.set(slotAt(event.x));
        isDragging.set(false);
        isMenuOpen.set(false);
      },
      onActivate: event => {
        'worklet';
        if (isMenuOpen.get()) {
          return;
        }
        isDragging.set(true);
        raise(startSlot.get());

        // Switched to like any tab the finger reaches, the one it started on
        // included when that isn't the tab on screen: the slide has taken the
        // touch from its Pressable, so nothing else would select it.
        const slot = slotAt(event.x);
        if (slot !== heldSlot.get() || slot !== focusedSlot.get()) {
          heldSlot.set(slot);
          scheduleOnRN(handleHover, slot);
        }
      },
      onUpdate: event => {
        'worklet';
        if (!isDragging.get()) {
          return;
        }
        const slot = slotAt(event.x);
        if (slot !== heldSlot.get()) {
          heldSlot.set(slot);
          scheduleOnRN(handleHover, slot);
        }
      },
      // The touch is over, whatever happened during it.
      onFinalize: () => {
        'worklet';
        isDragging.set(false);
        heldSlot.set(-1);
        lift.set(withTiming(0, { duration: LIFT_MS }));
      },
    };

    const hold: LongPressGestureConfig = {
      minDuration: HOLD_MS,
      maxDistance: DRAG_SLOP,
      hitSlop: Spacings.sm,
      onActivate: event => {
        'worklet';
        if (!isDragging.get()) {
          raise(slotAt(event.x));
        }
      },
      // Let go in place: the hold kept the Pressable from seeing a tap, so
      // select the tab here. Moving on ends it canceled, as the pan takes over.
      onDeactivate: event => {
        'worklet';
        if (event.canceled || isDragging.get() || isMenuOpen.get()) {
          return;
        }
        const slot = slotAt(event.x);
        // Ahead of the navigation, so the pill heads straight there.
        focusedSlot.set(slot);
        scheduleOnRN(selectTab, slot);
      },
    };

    const menu: LongPressGestureConfig = {
      minDuration: MENU_MS,
      maxDistance: DRAG_SLOP,
      hitSlop: Spacings.sm,
      onActivate: event => {
        'worklet';
        const slot = slotAt(event.x);
        if (isDragging.get() || slot !== chatPosition) {
          return;
        }
        isMenuOpen.set(true);
        heldSlot.set(-1);
        lift.set(withTiming(0, { duration: LIFT_MS }));
        scheduleOnRN(
          handleLongPress,
          slot,
          event.absoluteX - event.x,
          event.absoluteY - event.y,
        );
      },
    };

    return { pan, hold, menu };
  }, [
    tabCount,
    chatPosition,
    lift,
    focusedSlot,
    heldSlot,
    startSlot,
    isDragging,
    isMenuOpen,
    handleLift,
    handleHover,
    handleLongPress,
    selectTab,
  ]);

  const gesture = useSimultaneousGestures(
    usePanGesture(gestureConfigs.pan),
    useLongPressGesture(gestureConfigs.hold),
    useLongPressGesture(gestureConfigs.menu),
  );

  const pillStyle = useAnimatedStyle(() => ({
    transform: [{ translateX: pillX.get() }, { scale: 1 + 0.08 * lift.get() }],
  }));

  const tooltipStyle = useAnimatedStyle(() => ({
    opacity: lift.get(),
    transform: [
      { translateX: pillX.get() },
      { translateY: (1 - lift.get()) * Spacings.xs },
    ],
  }));

  const liftedTab =
    liftedPosition === undefined ? undefined : tabs[liftedPosition];

  return (
    <View
      onLayout={handleLayout}
      accessibilityRole="tablist"
      style={[
        styles.container,
        {
          paddingBottom: Math.max(insets.bottom, Spacings.md),
          paddingLeft: insets.left,
          paddingRight: insets.right,
        },
      ]}
    >
      <GestureDetector gesture={gesture}>
        <View ref={rowRef} style={styles.row}>
          <Animated.View
            pointerEvents="none"
            style={[
              styles.pill,
              { backgroundColor: colors.surfaceContainer },
              pillStyle,
            ]}
          />
          {tabs.map(({ route, index, icon }, position) => {
            const focused = index === state.index;
            const isChat = position === chatPosition;

            const onAccessibilityAction = ({
              nativeEvent,
            }: AccessibilityActionEvent) => {
              if (nativeEvent.actionName === 'longpress') {
                measureAndOpenMenu(position);
              }
            };

            return (
              <Pressable
                key={route.key}
                onPress={() => selectTab(position)}
                accessibilityRole="tab"
                accessibilityState={{ selected: focused }}
                accessibilityLabel={t(icon.labelKey)}
                accessibilityActions={
                  isChat
                    ? [
                        {
                          name: 'longpress',
                          label: t('components.conversationsList.recent'),
                        },
                      ]
                    : undefined
                }
                onAccessibilityAction={
                  isChat ? onAccessibilityAction : undefined
                }
                hitSlop={Spacings.sm}
                style={styles.tab}
              >
                <PlatformIcon
                  iosIconName={icon.ios}
                  androidIconName={icon.android}
                  size={ICON_SIZE}
                  color={focused ? colors.onSurface : colors.onSurfaceDisabled}
                />
              </Pressable>
            );
          })}
          <Animated.View
            pointerEvents="none"
            importantForAccessibility="no-hide-descendants"
            accessibilityElementsHidden
            style={[styles.tooltip, tooltipStyle]}
          >
            {liftedTab && (
              <View
                style={[
                  styles.tooltipBubble,
                  { backgroundColor: colors.onSurface },
                ]}
              >
                <Text
                  variant="caption"
                  bold
                  numberOfLines={1}
                  style={{ color: colors.surface }}
                >
                  {t(liftedTab.icon.labelKey)}
                </Text>
              </View>
            )}
          </Animated.View>
        </View>
      </GestureDetector>
      <ChatTabMenu
        visible={menuVisible}
        anchor={menuAnchor}
        gap={PILL_OVERHANG + Spacings.sm}
        onClose={closeMenu}
        onOpenConversation={handleOpenConversation}
        onNewChat={handleNewChat}
      />
    </View>
  );
};

export const renderChatTabBar = (props: BottomTabBarProps) => (
  <ChatTabBar {...props} />
);

const styles = StyleSheet.create({
  container: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    alignItems: 'center',
    // Room for the pill above the icons, so the bar's height (which the
    // screens above lay out from) covers all of it.
    paddingTop: PILL_OVERHANG,
  },
  row: {
    flexDirection: 'row',
  },
  tab: {
    width: TAB_WIDTH,
    height: TAB_HEIGHT,
    alignItems: 'center',
    justifyContent: 'center',
  },
  pill: {
    position: 'absolute',
    left: 0,
    top: -PILL_OVERHANG,
    width: TAB_WIDTH,
    height: TAB_HEIGHT + 2 * PILL_OVERHANG,
    borderRadius: TAB_HEIGHT / 2 + PILL_OVERHANG,
  },
  tooltip: {
    position: 'absolute',
    left: (TAB_WIDTH - TOOLTIP_WIDTH) / 2,
    bottom: TAB_HEIGHT + PILL_OVERHANG + Spacings.md,
    width: TOOLTIP_WIDTH,
    alignItems: 'center',
  },
  tooltipBubble: {
    paddingHorizontal: Spacings.md,
    paddingVertical: Spacings.xs,
    borderRadius: Spacings.md,
  },
});
