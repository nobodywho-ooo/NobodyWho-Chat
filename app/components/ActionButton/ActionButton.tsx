import React from 'react';
import { Pressable } from 'react-native';
import {
  LiquidGlassView,
  isLiquidGlassSupported,
} from '@callstack/liquid-glass';
import type { AndroidIconName, IosIconName } from 'types';
import { PlatformIcon } from '../PlatformIcon/PlatformIcon';
import { Text } from '../Text/Text';
import { useStyled } from 'hooks';
import { useTheme } from 'context';

import styles from './ActionButton.styles';

interface ActionButtonProps {
  icon?: {
    iosIconName: IosIconName;
    androidIconName: AndroidIconName;
  };
  label: string;
  onPress: () => void;
}

export const ActionButton: React.FC<ActionButtonProps> = ({
  icon,
  label,
  onPress,
}) => {
  const { colors } = useStyled();
  const theme = useTheme();

  return (
    <Pressable
      onPress={onPress}
      style={({ pressed }) => [
        styles.actionButton,
        isLiquidGlassSupported
          ? styles.glassButton
          : [
              { backgroundColor: colors.surfaceContainer },
              pressed && styles.pressed,
            ],
      ]}
    >
      {isLiquidGlassSupported && (
        <LiquidGlassView interactive colorScheme={theme} style={styles.glass} />
      )}
      {icon && (
        <PlatformIcon
          iosIconName={icon.iosIconName}
          androidIconName={icon.androidIconName}
          color={colors.onSurface}
        />
      )}
      <Text variant="body1" style={styles.actionLabel}>
        {label}
      </Text>
    </Pressable>
  );
};
