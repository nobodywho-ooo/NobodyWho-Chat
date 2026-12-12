import React, { useCallback, useEffect, useState } from 'react';
import { LayoutChangeEvent, View } from 'react-native';
import { router } from 'expo-router';
import { useDrawerStatus } from 'expo-router/drawer';
import { useTranslation } from 'react-i18next';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import LinearGradient from 'react-native-linear-gradient';
import { setAppState } from 'database';
import {
  ActionButton,
  Button,
  IconButton,
  Text,
  iconButtonSize,
} from 'components';
import { ConversationSearchField, ConversationsList } from './components';
import { useModels, useStyled } from 'hooks';
import { withAlpha } from 'helpers';
import { isChatPipeline } from 'types';
import { Spacings } from 'style';
import { Routes, useSidebar } from 'navigation';

import styles, {
  FLOATING_BUTTON_BOTTOM,
  RAIL_BUTTON_PITCH,
  RAIL_FIRST_BUTTON_CENTER,
} from './DrawerContentScreen.styles';

interface DrawerContentScreenProps {
  onCloseDrawer: () => void;
  isChatFocused?: boolean;
  onHideSidebar?: () => void;
  railInsetRight?: number; // The safe-area inset of the right edge - Duo
}

export const DrawerContentScreen: React.FC<DrawerContentScreenProps> = ({
  onCloseDrawer,
  isChatFocused = true,
  onHideSidebar,
  railInsetRight = 0,
}) => {
  const { t } = useTranslation();
  const { models } = useModels();
  const { colors } = useStyled();
  const { isSidebarLayout } = useSidebar();
  // Duo sidebar matches the Settings screen background
  const backgroundColor = isSidebarLayout
    ? colors.surfaceSecondary
    : colors.surfaceMuted;
  const insets = useSafeAreaInsets();

  const drawerStatus = useDrawerStatus();
  const [isSearching, setSearching] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [actionButtonHeight, setActionButtonHeight] = useState<number>();

  const closeSearch = useCallback(() => {
    setSearching(false);
    setSearchQuery('');
  }, []);

  const handleSearchPress = useCallback(() => setSearching(true), []);

  const handleSearchBlur = useCallback(() => {
    if (!searchQuery.trim()) {
      closeSearch();
    }
  }, [searchQuery, closeSearch]);

  useEffect(() => {
    if (drawerStatus === 'closed') {
      closeSearch();
    }
  }, [drawerStatus, closeSearch]);

  const handleActionButtonLayout = useCallback((event: LayoutChangeEvent) => {
    const { height } = event.nativeEvent.layout;
    setActionButtonHeight(current => (current === height ? current : height));
  }, []);

  const closeDrawer = useCallback(() => {
    closeSearch();
    onCloseDrawer();
  }, [closeSearch, onCloseDrawer]);

  // An answer being written goes on while these are open: the chat stays
  // mounted under them, and whatever there would pull the model from under it
  // (selecting or deleting one, an assistant setting) stops it on the way.
  const handleModelsPress = useCallback(() => {
    router.navigate(Routes.models);
    closeDrawer();
  }, [closeDrawer]);

  const handleSettingsPress = useCallback(() => {
    router.navigate(Routes.settings);
    closeDrawer();
  }, [closeDrawer]);

  const showChat = useCallback(() => {
    router.navigate(Routes.chat);
    closeDrawer();
  }, [closeDrawer]);

  const handleNewChatPress = useCallback(() => {
    setAppState({ conversationIdInUse: undefined });
    showChat();
  }, [showChat]);

  const [newChatHeight, setNewChatHeight] = useState(0);

  const handleNewChatLayout = useCallback((event: LayoutChangeEvent) => {
    const { height } = event.nativeEvent.layout;
    setNewChatHeight(current => (current === height ? current : height));
  }, []);

  const showNewChat = models.some(({ pipeline }) => isChatPipeline(pipeline));
  const newChatBottom = Math.max(
    FLOATING_BUTTON_BOTTOM,
    insets.bottom + Spacings.md,
  );
  const listBottomInset = showNewChat
    ? newChatBottom + newChatHeight + Spacings.lg
    : 0;
  const hasRail = railInsetRight > 0;
  const buttonSize = iconButtonSize();

  const settingsButton = (
    <IconButton
      icon={{ iosIconName: 'gearshape', androidIconName: 'settings' }}
      accessibilityRole="button"
      accessibilityLabel={t('screens.drawerContent.settings')}
      onPress={handleSettingsPress}
    />
  );
  const closeButton = (
    <IconButton
      icon={{ iosIconName: 'xmark', androidIconName: 'close' }}
      accessibilityRole="button"
      onPress={closeDrawer}
    />
  );

  return (
    <View
      style={[styles.container, hasRail && { paddingRight: railInsetRight }]}
    >
      {onHideSidebar ? (
        <View style={styles.headerContainer}>
          <IconButton
            icon={{
              iosIconName: 'sidebar.left',
              androidIconName: 'left_panel_close',
            }}
            accessibilityRole="button"
            accessibilityLabel={t('navigation.hideSidebar')}
            onPress={onHideSidebar}
          />
          <Text variant="h3" bold style={styles.centeredTitle}>
            nobodywho
          </Text>
          {settingsButton}
        </View>
      ) : (
        <View style={styles.headerContainer}>
          <Text variant="h3" bold>
            nobodywho
          </Text>
          {hasRail ? (
            <View style={{ height: buttonSize }} />
          ) : (
            <View style={styles.headerButtons}>
              {settingsButton}
              {closeButton}
            </View>
          )}
        </View>
      )}

      <View style={styles.actionsContainer}>
        {isSearching ? (
          <ConversationSearchField
            value={searchQuery}
            onChangeText={setSearchQuery}
            onClose={closeSearch}
            onBlur={handleSearchBlur}
            height={actionButtonHeight}
          />
        ) : (
          <>
            <View onLayout={handleActionButtonLayout}>
              <ActionButton
                icon={{
                  iosIconName: 'magnifyingglass',
                  androidIconName: 'search',
                }}
                label={t('screens.drawerContent.search')}
                onPress={handleSearchPress}
              />
            </View>
            <ActionButton
              icon={{
                iosIconName: 'square.stack.3d.up',
                androidIconName: 'layers',
              }}
              label={t('screens.drawerContent.models')}
              onPress={handleModelsPress}
            />
          </>
        )}
      </View>

      <ConversationsList
        onSelect={showChat}
        searchQuery={searchQuery}
        bottomInset={listBottomInset}
        showSelection={isChatFocused}
      />

      <LinearGradient
        pointerEvents="none"
        colors={[
          withAlpha(backgroundColor, 0),
          withAlpha(backgroundColor, 0.9),
        ]}
        start={{ x: 0, y: 0 }}
        end={{ x: 0, y: 1 }}
        style={styles.bottomGradient}
      />

      {hasRail && (
        <View
          style={[
            styles.railButtons,
            {
              top: RAIL_FIRST_BUTTON_CENTER - buttonSize / 2,
              gap: RAIL_BUTTON_PITCH - buttonSize,
            },
          ]}
        >
          {closeButton}
          {settingsButton}
        </View>
      )}

      {showNewChat && (
        <Button
          title={t('screens.drawerContent.newChat')}
          variant="secondary"
          icon={{ iosIconName: 'plus.bubble', androidIconName: 'add_comment' }}
          onPress={handleNewChatPress}
          onLayout={handleNewChatLayout}
          style={[
            styles.floatingButton,
            { bottom: newChatBottom, marginRight: railInsetRight },
          ]}
        />
      )}
    </View>
  );
};
