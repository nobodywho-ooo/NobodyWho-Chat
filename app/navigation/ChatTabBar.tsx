import React, { use, useCallback } from 'react';
import {
  Pressable,
  StyleSheet,
  View,
  type LayoutChangeEvent,
} from 'react-native';
import { useTranslation } from 'react-i18next';
import {
  BottomTabBarHeightCallbackContext,
  type BottomTabBarProps,
} from 'expo-router/tabs';
import { PlatformIcon } from 'components';
import { haptics } from 'helpers';
import { useStyled } from 'hooks';
import { Spacings } from 'style';
import type { AndroidIconName, IosIconName } from 'types';

const ICON_SIZE = 24;
const TAB_WIDTH = 64;
const TAB_HEIGHT = 36;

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

// The bar under the chat's input bar: a row of filled icons, the selected one
// in the text colour and the others greyed out.
//
// It floats over the bottom of the screens, with no background of its own, so
// the tabs reach the bottom edge and the input bar's glass shadow isn't
// clipped where the screen would otherwise end. The screens pad themselves
// by its height (BottomTabBarHeightContext); the chat's input bar fades the
// conversation out behind it.
export const ChatTabBar: React.FC<BottomTabBarProps> = ({
  state,
  emitter,
  navigateToTab,
  insets,
}) => {
  const { t } = useTranslation();
  const { colors } = useStyled();
  const reportHeight = use(BottomTabBarHeightCallbackContext);

  const handleLayout = useCallback(
    ({ nativeEvent }: LayoutChangeEvent) => {
      reportHeight?.(nativeEvent.layout.height);
    },
    [reportHeight],
  );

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
      <View style={styles.row}>
        {state.routes.map((route, index) => {
          const icon = TAB_ICONS[route.name];
          if (!icon) {
            return null;
          }

          const focused = index === state.index;

          const onPress = () => {
            const event = emitter.emit({
              type: 'tabPress',
              target: route.key,
              canPreventDefault: true,
            });

            if (!focused && !event.defaultPrevented) {
              haptics.selection();
              navigateToTab(route.key);
            }
          };

          return (
            <Pressable
              key={route.key}
              onPress={onPress}
              accessibilityRole="tab"
              accessibilityState={{ selected: focused }}
              accessibilityLabel={t(icon.labelKey)}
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
      </View>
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
    paddingTop: Spacings.xs,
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
});
