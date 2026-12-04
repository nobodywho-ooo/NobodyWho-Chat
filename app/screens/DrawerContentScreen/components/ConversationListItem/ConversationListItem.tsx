import React, { memo, useCallback, useMemo, useRef } from 'react';
import { Platform, Pressable, StyleSheet, View } from 'react-native';
import {
  MenuView,
  type MenuAction,
  type MenuComponentRef,
  type NativeActionEvent,
} from '@react-native-menu/menu';
import { useTranslation } from 'react-i18next';
import { PlatformIcon, Text } from 'components';
import { capitalize, isIOS } from 'helpers';
import { useStyled } from 'hooks';
import { Conversation } from 'types';

import styles, { PIN_ICON_SIZE } from './ConversationListItem.styles';

export type ConversationMenuAction = 'pin' | 'unpin' | 'rename' | 'delete';

const MENU_ACTIONS: readonly string[] = ['pin', 'unpin', 'rename', 'delete'];

const isConversationMenuAction = (
  event: string,
): event is ConversationMenuAction => MENU_ACTIONS.includes(event);

interface ConversationListItemProps {
  conversation: Conversation;
  isSelected: boolean;
  isHighlighted: boolean;
  isDisabled?: boolean;
  onPress: (conversation: Conversation) => void;
  onMenuOpen: (conversation: Conversation) => void;
  onMenuWillClose: () => void;
  onMenuClose: () => void;
  onMenuAction: (
    conversation: Conversation,
    action: ConversationMenuAction,
  ) => void;
}

export const ConversationListItem = memo<ConversationListItemProps>(
  ({
    conversation,
    isSelected,
    isHighlighted,
    isDisabled = false,
    onPress,
    onMenuOpen,
    onMenuWillClose,
    onMenuClose,
    onMenuAction,
  }) => {
    const { t } = useTranslation();
    const { colors } = useStyled();
    const menuRef = useRef<MenuComponentRef>(null);

    const actions = useMemo<MenuAction[]>(() => {
      const pinAction: MenuAction = conversation.isPinned
        ? {
            id: 'unpin',
            title: t('components.conversationsList.unpin'),
            titleColor: colors.onSurface,
            imageColor: colors.onSurface,
            image: Platform.select({ ios: 'pin.slash', android: 'push_pin' }),
          }
        : {
            id: 'pin',
            title: t('components.conversationsList.pin'),
            titleColor: colors.onSurface,
            imageColor: colors.onSurface,
            image: Platform.select({ ios: 'pin', android: 'push_pin' }),
          };

      const renameAction: MenuAction = {
        id: 'rename',
        title: t('components.conversationsList.rename'),
        titleColor: colors.onSurface,
        imageColor: colors.onSurface,
        image: Platform.select({ ios: 'pencil', android: 'ic_menu_edit' }),
      };

      const deleteAction: MenuAction = {
        id: 'delete',
        title: t('components.conversationsList.delete'),
        attributes: { destructive: true },
        titleColor: colors.dangerSurface,
        imageColor: colors.dangerSurface,
        image: Platform.select({ ios: 'trash', android: 'ic_menu_delete' }),
      };

      return isIOS
        ? [
            {
              id: 'edit-section',
              title: '',
              displayInline: true,
              subactions: [pinAction, renameAction],
            },
            {
              id: 'delete-section',
              title: '',
              displayInline: true,
              subactions: [deleteAction],
            },
          ]
        : [pinAction, renameAction, deleteAction];
    }, [t, colors.onSurface, colors.dangerSurface, conversation.isPinned]);

    const isPressTakenByMenuRef = useRef(false);

    const handlePressIn = useCallback(() => {
      isPressTakenByMenuRef.current = false;
    }, []);

    const handlePress = useCallback(() => {
      if (isPressTakenByMenuRef.current) {
        return;
      }

      onPress(conversation);
    }, [onPress, conversation]);

    const handleMenuOpen = useCallback(() => {
      isPressTakenByMenuRef.current = true;
      onMenuOpen(conversation);
    }, [onMenuOpen, conversation]);

    const handleLongPress = useCallback(() => {
      onMenuOpen(conversation);
      menuRef.current?.show();
    }, [onMenuOpen, conversation]);

    const handlePressAction = useCallback(
      ({ nativeEvent }: NativeActionEvent) => {
        if (isConversationMenuAction(nativeEvent.event)) {
          onMenuAction(conversation, nativeEvent.event);
        }
      },
      [onMenuAction, conversation],
    );

    const row = (
      <Pressable
        onPressIn={handlePressIn}
        onPress={handlePress}
        onLongPress={isIOS || isDisabled ? undefined : handleLongPress}
        accessibilityRole="button"
        accessibilityHint={
          isDisabled
            ? undefined
            : t('components.conversationsList.longPressHint')
        }
        style={({ pressed }) => [
          styles.item,
          {
            backgroundColor:
              !isDisabled && (pressed || isHighlighted)
                ? colors.surfaceContainer
                : 'transparent',
          },
        ]}
      >
        <Text
          style={[
            styles.itemText,
            { color: isDisabled ? colors.onSurfaceDisabled : colors.onSurface },
          ]}
          numberOfLines={1}
          bold={isSelected}
        >
          {capitalize(conversation.title)}
        </Text>
        {conversation.isPinned && (
          <View
            accessible
            accessibilityLabel={t('components.conversationsList.pinned')}
          >
            <PlatformIcon
              iosIconName="pin.fill"
              androidIconName="push_pin"
              size={PIN_ICON_SIZE}
              color={colors.onSurfaceVariant}
            />
          </View>
        )}
      </Pressable>
    );

    if (isDisabled) {
      return <View style={styles.container}>{row}</View>;
    }

    if (isIOS) {
      return (
        <MenuView
          style={styles.container}
          shouldOpenOnLongPress
          actions={actions}
          onOpenMenu={handleMenuOpen}
          onWillCloseMenu={onMenuWillClose}
          onCloseMenu={onMenuClose}
          onPressAction={handlePressAction}
        >
          {row}
        </MenuView>
      );
    }

    return (
      <View collapsable={false} style={styles.container}>
        <MenuView
          ref={menuRef}
          style={StyleSheet.absoluteFill}
          actions={actions}
          onCloseMenu={onMenuClose}
          onPressAction={handlePressAction}
        />
        {row}
      </View>
    );
  },
);
