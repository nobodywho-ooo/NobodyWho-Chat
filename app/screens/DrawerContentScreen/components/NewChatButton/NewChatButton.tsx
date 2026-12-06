import React from 'react';
import {
  LayoutChangeEvent,
  Pressable,
  StyleProp,
  Text,
  View,
  ViewStyle,
} from 'react-native';
import {
  LiquidGlassView,
  isLiquidGlassSupported,
} from '@callstack/liquid-glass';
import { Button, PlatformIcon } from 'components';
import { useTheme } from 'context';

import styles, { GLASS_TINT, LABEL_COLOR } from './NewChatButton.styles';

interface NewChatButtonProps {
  title: string;
  onPress: () => void;
  onLayout?: (event: LayoutChangeEvent) => void;
  style?: StyleProp<ViewStyle>;
}

const ICON_SIZE = 20;

export const NewChatButton: React.FC<NewChatButtonProps> = ({
  title,
  onPress,
  onLayout,
  style,
}) => {
  const theme = useTheme();

  if (!isLiquidGlassSupported || theme === 'dark') {
    return (
      <Button
        title={title}
        variant="secondary"
        icon={{ iosIconName: 'plus.bubble', androidIconName: 'add_comment' }}
        onPress={onPress}
        onLayout={onLayout}
        style={style}
      />
    );
  }

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={title}
      onPress={onPress}
      onLayout={onLayout}
      style={[styles.container, style]}
    >
      <LiquidGlassView
        interactive
        colorScheme="dark"
        tintColor={GLASS_TINT}
        style={styles.glass}
      >
        <View pointerEvents="none" style={styles.fill} />
        <View pointerEvents="none" style={styles.content}>
          <PlatformIcon
            iosIconName="square.and.pencil"
            androidIconName="add_comment"
            size={ICON_SIZE}
            color={LABEL_COLOR}
          />
          <Text style={styles.label}>{title}</Text>
        </View>
      </LiquidGlassView>
    </Pressable>
  );
};
