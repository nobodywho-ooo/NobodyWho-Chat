import React, { useEffect, useMemo } from 'react';
import {
  Modal,
  Pressable,
  StyleSheet,
  useWindowDimensions,
} from 'react-native';
import Animated, {
  useAnimatedStyle,
  useSharedValue,
  withSpring,
  withTiming,
} from 'react-native-reanimated';
import { useTranslation } from 'react-i18next';
import { PlatformIcon, Text } from 'components';
import { capitalize, withAlpha } from 'helpers';
import { useConversations, useStyled, useSystemModelStates } from 'hooks';
import { isModelUsable } from 'services';
import { Spacings } from 'style';
import type { Conversation } from 'types';

const RECENT_COUNT = 3;
const MENU_MAX_WIDTH = 280;
const ICON_SIZE = 18;
const OPEN_SPRING = { damping: 22, stiffness: 320, mass: 0.8 };
const CLOSE_MS = 150;

// The tab the menu grows out of, in window coordinates.
export interface ChatTabMenuAnchor {
  x: number;
  y: number;
  width: number;
}

interface ChatTabMenuProps {
  visible: boolean;
  anchor: ChatTabMenuAnchor | undefined;
  // Space between the anchor's top and the menu's bottom edge.
  gap: number;
  onClose: () => void;
  onOpenConversation: (conversation: Conversation) => void;
  onNewChat: () => void;
}

// The most recently used, pinned or not (the drawer is where pins rank),
// oldest first: the latest sits right above New Chat, nearest the finger.
const latest = (conversations: Conversation[]) =>
  [...conversations]
    .sort((a, b) =>
      a.lastUsed === b.lastUsed
        ? b.id - a.id
        : a.lastUsed < b.lastUsed
          ? 1
          : -1,
    )
    .slice(0, RECENT_COUNT)
    .reverse();

interface MenuItemProps {
  label: string;
  icon: Pick<
    React.ComponentProps<typeof PlatformIcon>,
    'iosIconName' | 'androidIconName'
  >;
  disabled?: boolean;
  onPress: () => void;
}

const MenuItem: React.FC<MenuItemProps> = ({
  label,
  icon,
  disabled = false,
  onPress,
}) => {
  const { colors } = useStyled();
  const color = disabled ? colors.onSurfaceDisabled : colors.onSurface;

  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      accessibilityRole="menuitem"
      accessibilityState={{ disabled }}
      style={({ pressed }) => [
        styles.item,
        pressed && { backgroundColor: colors.surfaceSelectable },
      ]}
    >
      <PlatformIcon {...icon} size={ICON_SIZE} color={color} />
      <Text numberOfLines={1} style={[styles.itemLabel, { color }]}>
        {label}
      </Text>
    </Pressable>
  );
};

// Long press on the chat tab: the latest conversations and a new chat, in a
// card growing out of the tab over a veiled screen. A Modal, so the veil also
// covers the native header.
export const ChatTabMenu: React.FC<ChatTabMenuProps> = ({
  visible,
  anchor,
  gap,
  onClose,
  onOpenConversation,
  onNewChat,
}) => {
  const { t } = useTranslation();
  const { colors } = useStyled();
  const window = useWindowDimensions();
  const { conversations } = useConversations();
  const systemModelStates = useSystemModelStates();
  const recent = useMemo(
    () => (visible ? latest(conversations) : []),
    [visible, conversations],
  );

  const progress = useSharedValue(0);

  useEffect(() => {
    if (visible) {
      progress.set(0);
      progress.set(withSpring(1, OPEN_SPRING));
    } else {
      progress.set(withTiming(0, { duration: CLOSE_MS }));
    }
  }, [visible, progress]);

  const cardStyle = useAnimatedStyle(() => ({
    opacity: Math.min(1, progress.get() * 2),
    transform: [{ scale: 0.6 + 0.4 * progress.get() }],
  }));

  if (!anchor) {
    return null;
  }

  const width = Math.min(MENU_MAX_WIDTH, window.width - 2 * Spacings.lg);
  const left = Math.min(
    Math.max(anchor.x - Spacings.xs, Spacings.lg),
    window.width - width - Spacings.lg,
  );
  const originX = anchor.x + anchor.width / 2 - left;

  return (
    <Modal
      visible={visible}
      transparent
      animationType="fade"
      statusBarTranslucent
      navigationBarTranslucent
      onRequestClose={onClose}
    >
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={t('navigation.close')}
        onPress={onClose}
        style={[
          StyleSheet.absoluteFill,
          { backgroundColor: withAlpha(colors.surface, 0.7) },
        ]}
      />
      <Animated.View
        accessibilityRole="menu"
        style={[
          styles.card,
          {
            left,
            width,
            bottom: window.height - anchor.y + gap,
            backgroundColor: colors.surfaceRaised,
            borderColor: colors.border,
            shadowColor: colors.shadow,
            transformOrigin: [originX, '100%', 0],
          },
          cardStyle,
        ]}
      >
        {recent.map(conversation => (
          <MenuItem
            key={conversation.id}
            label={capitalize(conversation.title)}
            icon={{
              iosIconName: 'bubble.left',
              androidIconName: 'chat_bubble',
            }}
            disabled={!isModelUsable(conversation.modelId, systemModelStates)}
            onPress={() => onOpenConversation(conversation)}
          />
        ))}
        <MenuItem
          label={t('screens.drawerContent.newChat')}
          icon={{
            iosIconName: 'plus.circle.fill',
            androidIconName: 'add_circle',
          }}
          onPress={onNewChat}
        />
      </Animated.View>
    </Modal>
  );
};

const styles = StyleSheet.create({
  card: {
    position: 'absolute',
    paddingVertical: Spacings.sm,
    borderRadius: Spacings.xl,
    borderWidth: StyleSheet.hairlineWidth,
    shadowOffset: { width: 0, height: Spacings.xs },
    shadowOpacity: 1,
    shadowRadius: Spacings.lg,
    elevation: 8,
  },
  item: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacings.md,
    paddingHorizontal: Spacings.lg,
    paddingVertical: Spacings.md,
  },
  itemLabel: {
    flex: 1,
  },
});
