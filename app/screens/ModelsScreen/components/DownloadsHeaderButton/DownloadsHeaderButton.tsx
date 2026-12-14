import React from 'react';
import { Pressable, View } from 'react-native';
import Svg, { Circle } from 'react-native-svg';
import { useTranslation } from 'react-i18next';
import { PlatformIcon, Text } from 'components';
import { overallDownloadProgress } from 'helpers';
import { useModelDownloads, useStyled } from 'hooks';

import styles, {
  RING_CIRCUMFERENCE,
  RING_RADIUS,
  RING_SIZE,
  RING_STROKE,
} from './DownloadsHeaderButton.styles';

const ICON_SIZE = 14;
const RING_CENTER = RING_SIZE / 2;

interface DownloadsHeaderButtonProps {
  // Every download stopped short of the end and waits to be resumed.
  interrupted?: boolean;
  onPress: () => void;
}

export const DownloadsHeaderButton: React.FC<DownloadsHeaderButtonProps> = ({
  interrupted = false,
  onPress,
}) => {
  const { t } = useTranslation();
  const { colors } = useStyled();
  const { downloads } = useModelDownloads();
  const count = downloads.length;
  const progress = Math.min(overallDownloadProgress(downloads), 1);

  return (
    <Pressable
      onPress={onPress}
      hitSlop={8}
      accessibilityRole="button"
      accessibilityLabel={t(
        interrupted
          ? 'screens.models.downloadsInterrupted'
          : 'screens.models.downloadsInProgress',
        { count },
      )}
      style={({ pressed }) => [styles.button, pressed && styles.pressed]}
      testID="downloads-header-button"
    >
      <Svg width={RING_SIZE} height={RING_SIZE} style={styles.ring}>
        <Circle
          cx={RING_CENTER}
          cy={RING_CENTER}
          r={RING_RADIUS}
          fill="none"
          stroke={colors.border}
          strokeWidth={RING_STROKE}
        />
        <Circle
          cx={RING_CENTER}
          cy={RING_CENTER}
          r={RING_RADIUS}
          fill="none"
          stroke={colors.primary}
          strokeWidth={RING_STROKE}
          strokeLinecap="round"
          strokeDasharray={RING_CIRCUMFERENCE}
          strokeDashoffset={RING_CIRCUMFERENCE * (1 - progress)}
          transform={`rotate(-90 ${RING_CENTER} ${RING_CENTER})`}
          testID="downloads-progress-ring"
        />
      </Svg>
      <PlatformIcon
        iosIconName={interrupted ? 'pause.fill' : 'arrow.down'}
        androidIconName={interrupted ? 'pause' : 'arrow_downward'}
        size={ICON_SIZE}
        color={colors.onSurface}
      />
      <View
        pointerEvents="none"
        style={[
          styles.badge,
          { backgroundColor: colors.primary, borderColor: colors.surface },
        ]}
      >
        <Text
          variant="caption"
          bold
          allowFontScaling={false}
          style={[styles.badgeText, { color: colors.ctaContentPrimary }]}
        >
          {count}
        </Text>
      </View>
    </Pressable>
  );
};
