import React, { useCallback, useMemo } from 'react';
import { StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';
import {
  Stack,
  useNavigation,
  type NativeStackNavigationOptions,
} from 'expo-router';
import { DrawerActions } from 'expo-router/react-navigation';
import { useTranslation } from 'react-i18next';
import { IconButton } from 'components';
import { isIOS } from 'helpers';
import { useStyled } from 'hooks';
import { Spacings } from 'style';

import { useSidebar } from './Sidebar';

interface MenuToggleButtonProps {
  onPress: () => void;
  style?: StyleProp<ViewStyle>;
}

export const MenuToggleButton: React.FC<MenuToggleButtonProps> = ({
  onPress,
  style,
}) => {
  const { t } = useTranslation();
  const { isSidebarLayout } = useSidebar();

  return (
    <IconButton
      icon={
        isSidebarLayout
          ? { iosIconName: 'sidebar.left', androidIconName: 'left_panel_open' }
          : { iosIconName: 'line.3.horizontal', androidIconName: 'menu' }
      }
      accessibilityRole="button"
      accessibilityLabel={t(
        isSidebarLayout ? 'navigation.showSidebar' : 'navigation.openMenu',
      )}
      onPress={onPress}
      style={style}
    />
  );
};

export const useOpenMenu = () => {
  const navigation = useNavigation();
  const { isSidebarLayout, setSidebarOpen } = useSidebar();

  return useCallback(() => {
    if (isSidebarLayout) {
      setSidebarOpen(true);
      return;
    }

    navigation.dispatch(DrawerActions.openDrawer());
  }, [isSidebarLayout, setSidebarOpen, navigation]);
};

// iOS: UIKit collapses a navigation bar with nothing in it (no title, its items
// moved into the iPhone Duo's vertical bar or hidden while the sidebar shows)
// to zero height. The header height then drops to the 24-pt margin above the
// bar and the content laid out under it jumps up, as it did on every switch to
// the voice tab, whose bar shows nothing. The chat and voice bar therefore
// always holds a title: this one where nothing is shown, 1 pt because UIKit
// takes a title view of zero size for no title.
export const EmptyHeaderTitle = () => <View style={styles.emptyTitle} />;

export const renderEmptyHeaderTitle = () => <EmptyHeaderTitle />;

export const useMenuHeaderOptions = (
  title = '',
): NativeStackNavigationOptions => {
  const { colors } = useStyled();
  const { isSidebarShown } = useSidebar();
  const openMenu = useOpenMenu();

  return useMemo<NativeStackNavigationOptions>(() => {
    const shared: NativeStackNavigationOptions = {
      title,
      headerTransparent: true,
      headerShadowVisible: false,
      scrollEdgeEffects: { top: 'hidden' },
      headerTintColor: colors.onSurface,
      headerTitleStyle: { color: colors.onSurface },
      headerBackVisible: false,
    };

    if (isIOS || isSidebarShown) {
      return shared;
    }

    return {
      ...shared,
      headerLeft: () => (
        <MenuToggleButton
          onPress={openMenu}
          style={title ? styles.androidButtonBesideTitle : undefined}
        />
      ),
    };
  }, [title, colors.onSurface, isSidebarShown, openMenu]);
};

export const useMenuToolbar = (): React.ReactElement | null => {
  const { t } = useTranslation();
  const { isSidebarLayout, isSidebarShown } = useSidebar();
  const openMenu = useOpenMenu();

  return useMemo(() => {
    if (!isIOS || isSidebarShown) {
      return null;
    }

    return (
      <Stack.Toolbar placement="left">
        {isSidebarLayout ? (
          <Stack.Toolbar.View hidesSharedBackground>
            <MenuToggleButton onPress={openMenu} />
          </Stack.Toolbar.View>
        ) : (
          <Stack.Toolbar.Button icon="line.3.horizontal" onPress={openMenu}>
            {t('navigation.openMenu')}
          </Stack.Toolbar.Button>
        )}
      </Stack.Toolbar>
    );
  }, [t, isSidebarLayout, isSidebarShown, openMenu]);
};

export const usePushedScreenOptions = (): NativeStackNavigationOptions => {
  const { colors } = useStyled();

  return useMemo<NativeStackNavigationOptions>(
    () => ({
      headerTransparent: true,
      headerShadowVisible: false,
      scrollEdgeEffects: { top: 'hidden' },
      headerTintColor: colors.onSurface,
      headerTitleStyle: { color: colors.onSurface },
      headerBackButtonDisplayMode: 'minimal',
    }),
    [colors.onSurface],
  );
};

const styles = StyleSheet.create({
  androidButtonBesideTitle: {
    marginRight: Spacings.lg,
  },
  emptyTitle: {
    width: 1,
    height: 1,
  },
});
