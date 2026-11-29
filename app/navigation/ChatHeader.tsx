import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Alert, Platform, Pressable, StyleSheet, View } from 'react-native';
import { router, type NativeStackNavigationOptions } from 'expo-router';
import {
  MenuView,
  type MenuAction,
  type NativeActionEvent,
} from '@react-native-menu/menu';
import { useTranslation } from 'react-i18next';
import { setAppState } from 'database';
import {
  PlatformIcon,
  RenameConversationDialog,
  Text,
  fontSizes,
} from 'components';
import {
  capitalize,
  getFamilyIcon,
  isIOS,
  log,
  parameterCountLabel,
} from 'helpers';
import {
  useAppState,
  useConversations,
  useDeleteConversation,
  useModels,
  useStyled,
} from 'hooks';
import {
  pinConversation,
  renameConversation,
  unpinConversation,
} from 'repositories';
import { useAiService } from 'services';
import { Spacings } from 'style';
import { isChatPipeline } from 'types';

import { useMenuHeaderOptions } from './MenuHeader';
import { Routes } from './routes';

const ICON_SIZE = 22;
const HEADER_LOGO_SIZE = 22;
const MENU_ACTION_NEW_CHAT = 'new-chat';
const MENU_ACTION_TOGGLE_PIN = 'toggle-pin';
const MENU_ACTION_RENAME_CHAT = 'rename-chat';
const MENU_ACTION_DELETE_CHAT = 'delete-chat';

const useChatMenu = () => {
  const { t } = useTranslation();
  const { conversationIdInUse } = useAppState();
  const { conversations } = useConversations();
  const { slots } = useAiService();

  const conversation = conversations.find(
    ({ id }) => id === conversationIdInUse,
  );
  const isPinned = conversation?.isPinned ?? false;
  const conversationId = conversation?.id;
  const title = conversation ? capitalize(conversation.title) : undefined;

  const newChat = useCallback(() => {
    slots.chat.ref.current?.stopGeneration();
    setAppState({ conversationIdInUse: undefined });
  }, [slots]);

  const deleteConversation = useDeleteConversation();

  const deleteChat = useCallback(async () => {
    slots.chat.ref.current?.stopGeneration();

    if (conversationIdInUse === undefined) {
      return;
    }

    setAppState({ conversationIdInUse: undefined });
    await deleteConversation(conversationIdInUse);
  }, [conversationIdInUse, slots, deleteConversation]);

  const togglePin = useCallback(async () => {
    if (conversationId === undefined) {
      return;
    }

    try {
      if (isPinned) {
        await unpinConversation(conversationId);
      } else {
        await pinConversation(conversationId);
      }
    } catch (error) {
      log('Failed to update the conversation pin', error, { capture: true });
    }
  }, [conversationId, isPinned]);

  const submitRename = useCallback(
    async (newTitle: string) => {
      const trimmed = newTitle.trim();
      if (
        conversationId === undefined ||
        !trimmed ||
        capitalize(trimmed) === title
      ) {
        return;
      }

      try {
        await renameConversation(conversationId, trimmed);
      } catch (error) {
        log('Failed to rename conversation', error, { capture: true });
      }
    },
    [conversationId, title],
  );

  // iOS only: Android has no Alert.prompt, ChatHeaderRight shows
  // RenameConversationDialog instead.
  const promptRename = useCallback(() => {
    Alert.prompt(
      t('components.conversationsList.renameTitle'),
      undefined,
      [
        { text: t('common.cancel'), style: 'cancel' },
        {
          text: t('components.conversationsList.rename'),
          isPreferred: true,
          onPress: (newTitle?: string) => submitRename(newTitle ?? ''),
        },
      ],
      'plain-text',
      title,
    );
  }, [t, title, submitRename]);

  return {
    hasConversation: conversationIdInUse !== undefined,
    title,
    isPinned,
    newChat,
    togglePin,
    promptRename,
    submitRename,
    deleteChat,
  };
};

export const ChatHeaderRight = () => {
  const { t } = useTranslation();
  const { colors } = useStyled();
  const {
    hasConversation,
    title,
    isPinned,
    newChat,
    togglePin,
    promptRename,
    submitRename,
    deleteChat,
  } = useChatMenu();
  const [isRenaming, setRenaming] = useState(false);

  const handleMenuAction = useCallback(
    ({ nativeEvent }: NativeActionEvent) => {
      switch (nativeEvent.event) {
        case MENU_ACTION_NEW_CHAT:
          newChat();
          break;
        case MENU_ACTION_TOGGLE_PIN:
          togglePin();
          break;
        case MENU_ACTION_RENAME_CHAT:
          if (isIOS) {
            promptRename();
          } else {
            setRenaming(true);
          }
          break;
        case MENU_ACTION_DELETE_CHAT:
          deleteChat();
          break;
      }
    },
    [newChat, togglePin, promptRename, deleteChat],
  );

  const handleRenameSubmit = useCallback(
    (newTitle: string) => {
      setRenaming(false);
      submitRename(newTitle);
    },
    [submitRename],
  );

  const handleRenameCancel = useCallback(() => setRenaming(false), []);

  const newChatAction: MenuAction = {
    id: MENU_ACTION_NEW_CHAT,
    title: t('navigation.chatMenu.newChat'),
    titleColor: colors.onSurface,
    imageColor: colors.onSurface,
    image: Platform.select({
      ios: 'plus.bubble',
      // @react-native-menu/menu resolves Android images by drawable name; 'add_comment'
      // is the Material vector drawable bundled at res/drawable/add_comment.xml.
      android: 'add_comment',
    }),
  };

  const togglePinAction: MenuAction = {
    id: MENU_ACTION_TOGGLE_PIN,
    title: t(
      isPinned
        ? 'navigation.chatMenu.unpinChat'
        : 'navigation.chatMenu.pinChat',
    ),
    titleColor: colors.onSurface,
    imageColor: colors.onSurface,
    image: Platform.select({
      ios: isPinned ? 'pin.slash' : 'pin',
      android: 'push_pin',
    }),
  };

  const renameChatAction: MenuAction = {
    id: MENU_ACTION_RENAME_CHAT,
    title: t('navigation.chatMenu.renameChat'),
    titleColor: colors.onSurface,
    imageColor: colors.onSurface,
    image: Platform.select({ ios: 'pencil', android: 'ic_menu_edit' }),
  };

  const deleteChatAction: MenuAction = {
    id: MENU_ACTION_DELETE_CHAT,
    title: t('navigation.chatMenu.deleteChat'),
    attributes: { destructive: true },
    titleColor: colors.dangerSurface,
    imageColor: colors.dangerSurface,
    image: Platform.select({
      ios: 'trash',
      android: 'ic_menu_delete',
    }),
  };

  const actions: MenuAction[] = isIOS
    ? [
        {
          id: 'new-chat-section',
          title: '',
          displayInline: true,
          subactions: [newChatAction],
        },
        {
          id: 'edit-chat-section',
          title: '',
          displayInline: true,
          subactions: [togglePinAction, renameChatAction],
        },
        {
          id: 'delete-chat-section',
          title: '',
          displayInline: true,
          subactions: [deleteChatAction],
        },
      ]
    : [newChatAction, togglePinAction, renameChatAction, deleteChatAction];

  return (
    <View
      pointerEvents={hasConversation ? 'auto' : 'none'}
      accessibilityElementsHidden={!hasConversation}
      importantForAccessibility={
        hasConversation ? 'auto' : 'no-hide-descendants'
      }
    >
      <MenuView
        style={styles.menuButton}
        onPressAction={handleMenuAction}
        actions={actions}
      >
        <PlatformIcon
          iosIconName="ellipsis.circle"
          androidIconName="more_horiz"
          size={ICON_SIZE}
          color={hasConversation ? colors.onSurface : colors.onSurfaceDisabled}
        />
      </MenuView>
      {!isIOS && (
        <RenameConversationDialog
          title={isRenaming ? title : undefined}
          onSubmit={handleRenameSubmit}
          onCancel={handleRenameCancel}
        />
      )}
    </View>
  );
};

export const renderChatHeaderRight = () => <ChatHeaderRight />;

export const ChatHeaderTitle = () => {
  const { t } = useTranslation();
  const { colors } = useStyled();
  const { modelIdInUse } = useAppState();
  const { models } = useModels();
  const { slots } = useAiService();

  const chevronIconSize = fontSizes.h4 + (isIOS ? -4 : 4);
  const model = models.find(({ id }) => id === modelIdInUse);
  const parameterLabel = parameterCountLabel(model?.parameterCountBillions);
  const FamilyIcon = model ? getFamilyIcon(model.family) : undefined;
  const canChangeModel =
    models.filter(({ pipeline }) => isChatPipeline(pipeline)).length >= 2;

  const handlePress = useCallback(() => {
    slots.chat.ref.current?.stopGeneration();
    router.push({
      pathname: Routes.downloadedModels,
      params: { canDelete: 'false' },
    });
  }, [slots]);

  if (!model?.name) {
    return null;
  }

  return (
    <Pressable
      onPress={handlePress}
      disabled={!canChangeModel}
      accessibilityRole={canChangeModel ? 'button' : undefined}
      accessibilityHint={
        canChangeModel ? t('screens.drawerContent.changeModel') : undefined
      }
      style={({ pressed }) => [
        styles.titleContainer,
        { opacity: pressed ? 0.7 : 1 },
      ]}
    >
      {FamilyIcon && (
        <FamilyIcon
          width={HEADER_LOGO_SIZE}
          height={HEADER_LOGO_SIZE}
          color={colors.onSurface}
        />
      )}
      <View style={styles.titleTextContainer}>
        <Text variant="h4" bold numberOfLines={1} style={styles.titleText}>
          {model.name}
        </Text>
        {parameterLabel ? (
          <Text variant="h4" style={{ color: colors.onSurfaceVariant }}>
            {parameterLabel}
          </Text>
        ) : null}
      </View>
      {canChangeModel && (
        <PlatformIcon
          iosIconName="chevron.right"
          androidIconName="chevron_right"
          size={chevronIconSize}
          color={colors.onSurfaceVariant}
        />
      )}
    </Pressable>
  );
};

export const renderChatHeaderTitle = () => <ChatHeaderTitle />;

const renderNoTitle = () => null;

// iOS: a custom title view handed over while the screen mounts beside the
// sidebar is never placed in the bar — it stays at the window's top-left,
// hidden under the sidebar. Added one frame later, UIKit lays it out.
const useMountedAfterFirstFrame = () => {
  const [isMounted, setMounted] = useState(!isIOS);

  useEffect(() => {
    const frame = requestAnimationFrame(() => setMounted(true));
    return () => cancelAnimationFrame(frame);
  }, []);

  return isMounted;
};

// The chat's native header: the menu button (useMenuHeaderOptions), the model
// name and the More menu, a native bar item on iOS (into the vertical bar on
// iPhone Duo).
export const useChatHeaderOptions = (): NativeStackNavigationOptions => {
  const { t } = useTranslation();
  const {
    hasConversation,
    isPinned,
    newChat,
    togglePin,
    promptRename,
    deleteChat,
  } = useChatMenu();
  const menuOptions = useMenuHeaderOptions();
  const isTitleMounted = useMountedAfterFirstFrame();

  return useMemo<NativeStackNavigationOptions>(() => {
    const options: NativeStackNavigationOptions = {
      ...menuOptions,
      headerTitle: isTitleMounted ? renderChatHeaderTitle : renderNoTitle,
    };

    if (!isIOS) {
      return { ...options, headerRight: renderChatHeaderRight };
    }

    return {
      ...options,
      unstable_headerRightItems: () => [
        {
          type: 'menu',
          label: t('navigation.chatMenu.more'),
          icon: { type: 'sfSymbol', name: 'ellipsis' },
          disabled: !hasConversation,
          menu: {
            items: [
              {
                type: 'submenu',
                label: '',
                inline: true,
                items: [
                  {
                    type: 'action',
                    label: t('navigation.chatMenu.newChat'),
                    icon: { type: 'sfSymbol', name: 'plus.bubble' },
                    onPress: newChat,
                  },
                ],
              },
              {
                type: 'submenu',
                label: '',
                inline: true,
                items: [
                  {
                    type: 'action',
                    label: t(
                      isPinned
                        ? 'navigation.chatMenu.unpinChat'
                        : 'navigation.chatMenu.pinChat',
                    ),
                    icon: {
                      type: 'sfSymbol',
                      name: isPinned ? 'pin.slash' : 'pin',
                    },
                    onPress: togglePin,
                  },
                  {
                    type: 'action',
                    label: t('navigation.chatMenu.renameChat'),
                    icon: { type: 'sfSymbol', name: 'pencil' },
                    onPress: promptRename,
                  },
                ],
              },
              {
                type: 'submenu',
                label: '',
                inline: true,
                items: [
                  {
                    type: 'action',
                    label: t('navigation.chatMenu.deleteChat'),
                    icon: { type: 'sfSymbol', name: 'trash' },
                    destructive: true,
                    onPress: deleteChat,
                  },
                ],
              },
            ],
          },
        },
      ],
    };
  }, [
    t,
    hasConversation,
    isPinned,
    newChat,
    togglePin,
    promptRename,
    deleteChat,
    menuOptions,
    isTitleMounted,
  ]);
};

const styles = StyleSheet.create({
  menuButton: {
    width: ICON_SIZE * 2,
    height: ICON_SIZE * 2,
    alignItems: 'center',
    justifyContent: 'center',
  },
  titleContainer: {
    flexShrink: 1,
    minWidth: 0,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: isIOS ? 'center' : 'flex-start',
    gap: Spacings.sm,
    paddingRight: isIOS ? undefined : Spacings.md,
    marginHorizontal: Spacings.xl,
  },
  titleTextContainer: {
    flexShrink: 1,
    flexDirection: 'row',
    alignItems: 'baseline',
    gap: Spacings.xs,
  },
  titleText: {
    flexShrink: 1,
  },
});
