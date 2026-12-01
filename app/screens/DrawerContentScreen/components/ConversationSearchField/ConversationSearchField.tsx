import React, { FC } from 'react';
import { Pressable, TextInput, View } from 'react-native';
import { useTranslation } from 'react-i18next';
import {
  LiquidGlassView,
  isLiquidGlassSupported,
} from '@callstack/liquid-glass';
import { PlatformIcon } from 'components';
import { useStyled } from 'hooks';
import { useTheme } from 'context';

import styles from './ConversationSearchField.styles';

interface ConversationSearchFieldProps {
  value: string;
  onChangeText: (text: string) => void;
  onClose: () => void;
  onBlur?: () => void;
  height?: number;
}

export const ConversationSearchField: FC<ConversationSearchFieldProps> = ({
  value,
  onChangeText,
  onClose,
  onBlur,
  height,
}) => {
  const { t } = useTranslation();
  const { colors } = useStyled();
  const theme = useTheme();

  return (
    <View
      style={[
        styles.container,
        isLiquidGlassSupported
          ? styles.glassContainer
          : { backgroundColor: colors.surfaceContainer },
        height ? { height } : undefined,
      ]}
    >
      {isLiquidGlassSupported && (
        <LiquidGlassView colorScheme={theme} style={styles.glass} />
      )}
      <PlatformIcon
        iosIconName="magnifyingglass"
        androidIconName="search"
        color={colors.onSurface}
      />
      <TextInput
        autoFocus
        value={value}
        onChangeText={onChangeText}
        onBlur={onBlur}
        placeholder={t('screens.drawerContent.searchPlaceholder')}
        placeholderTextColor={colors.onSurfaceVariant}
        accessibilityLabel={t('screens.drawerContent.searchPlaceholder')}
        style={[styles.input, { color: colors.onSurface }]}
        autoCorrect={false}
        autoCapitalize="none"
        returnKeyType="search"
        submitBehavior="blurAndSubmit"
      />
      <Pressable
        onPress={onClose}
        hitSlop={8}
        accessibilityRole="button"
        accessibilityLabel={t('screens.drawerContent.closeSearch')}
        style={({ pressed }) => [
          styles.closeButton,
          pressed && { opacity: 0.6 },
        ]}
      >
        <PlatformIcon
          iosIconName="xmark.circle.fill"
          androidIconName="cancel"
          color={value ? colors.onSurface : colors.onSurfaceVariant}
        />
      </Pressable>
    </View>
  );
};
