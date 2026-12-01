import React, { ReactNode } from 'react';
import { StyleSheet } from 'react-native';
import Animated, { useAnimatedStyle } from 'react-native-reanimated';
import { router, useIsFocused, usePathname } from 'expo-router';
import {
  Drawer,
  useDrawerProgress,
  type DrawerContentComponentProps,
} from 'expo-router/drawer';
import { VoiceAssistantScreen } from 'screens';
import { useDrawerFrame, useSlotModel, useStyled } from 'hooks';
import {
  DrawerCoordinationProvider,
  DrawerOpenerReporter,
  DrawerStatusReporter,
  Routes,
  buildRightDrawerGesture,
  useDrawerCoordination,
} from 'navigation';
import { Spacings } from 'style';
import { ModelSlot } from 'types';

// The drawer's spring settles within a hair of closed, never exactly on it.
const CLOSED_PROGRESS = 0.01;

const VoiceDrawerSurface = ({ children }: { children: ReactNode }) => {
  const { colors } = useStyled();
  const frame = useDrawerFrame('right');
  const progress = useDrawerProgress();
  const visibility = useAnimatedStyle(() => ({
    opacity: progress.value > CLOSED_PROGRESS ? 1 : 0,
  }));

  return (
    <Animated.View
      style={[
        styles.surface,
        {
          backgroundColor: colors.surfaceSecondary,
          paddingTop: frame.paddingTop,
        },
        visibility,
      ]}
    >
      {children}
    </Animated.View>
  );
};

const renderVoiceAssistant = ({ navigation }: DrawerContentComponentProps) => (
  <VoiceDrawerSurface>
    <DrawerStatusReporter side="right" />
    <DrawerOpenerReporter side="right" navigation={navigation} />
    <VoiceAssistantScreen
      onCloseDrawer={() => navigation.closeDrawer()}
      onOpenModels={() => {
        router.navigate(Routes.models);
        navigation.closeDrawer();
      }}
    />
  </VoiceDrawerSurface>
);

const VoiceDrawer = () => {
  const { colors } = useStyled();
  const frame = useDrawerFrame('right');
  const { openSide, scrollGestures, swipeExclusion } = useDrawerCoordination();
  const chatModel = useSlotModel(ModelSlot.chat);
  const pathname = usePathname();
  const isFocused = useIsFocused();

  return (
    <Drawer
      drawerContent={renderVoiceAssistant}
      screenOptions={{
        headerShown: false,
        drawerPosition: 'right',
        drawerStyle: {
          backgroundColor: 'transparent',
          width: frame.width,
        },
        drawerType: 'front',
        overlayColor: colors.shadow,
        swipeEdgeWidth: frame.swipeEdgeWidth,
        configureGestureHandler: buildRightDrawerGesture(
          openSide === 'right',
          scrollGestures,
          swipeExclusion,
        ),
        swipeEnabled:
          chatModel !== undefined &&
          openSide !== 'left' &&
          isFocused &&
          pathname === Routes.chat,
      }}
    >
      <Drawer.Screen name="(main)" />
    </Drawer>
  );
};

export default function DrawersLayout() {
  return (
    <DrawerCoordinationProvider>
      <VoiceDrawer />
    </DrawerCoordinationProvider>
  );
}

const styles = StyleSheet.create({
  surface: {
    flex: 1,
    borderTopLeftRadius: Spacings.xxxl,
    borderBottomLeftRadius: Spacings.xxxl,
  },
});
