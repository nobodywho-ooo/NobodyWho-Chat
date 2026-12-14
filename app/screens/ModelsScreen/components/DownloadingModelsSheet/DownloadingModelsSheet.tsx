import React, { useMemo, useRef } from 'react';
import { Animated, Pressable, View } from 'react-native';
import LinearGradient from 'react-native-linear-gradient';
import { useTranslation } from 'react-i18next';
import { ModelCard, Sheet, Text, useSheetBottomClearance } from 'components';
import { modelDownloadProgress } from 'helpers';
import { useStyled } from 'hooks';
import { Model, ModelDownload } from 'types';

import styles, { TOP_FADE_HEIGHT } from './DownloadingModelsSheet.styles';

interface DownloadingModelsSheetProps {
  visible: boolean;
  downloads: ModelDownload[];
  // Downloads that stopped short of the end (they failed): pressing one
  // resumes it instead of offering to stop it.
  interruptedIds: ReadonlySet<number>;
  onStopPress: (model: Model) => void;
  onResumePress: (model: Model) => void;
  onStopAllPress: () => void;
  onClose: () => void;
}

export const DownloadingModelsSheet: React.FC<DownloadingModelsSheetProps> = ({
  visible,
  downloads,
  interruptedIds,
  onStopPress,
  onResumePress,
  onStopAllPress,
  onClose,
}) => {
  const { t } = useTranslation();
  const { colors } = useStyled();
  const bottomClearance = useSheetBottomClearance();

  const scrollY = useRef(new Animated.Value(0)).current;
  const topFadeOpacity = scrollY.interpolate({
    inputRange: [0, TOP_FADE_HEIGHT],
    outputRange: [0, 1],
    extrapolate: 'clamp',
  });
  const handleScroll = useMemo(
    () =>
      Animated.event([{ nativeEvent: { contentOffset: { y: scrollY } } }], {
        useNativeDriver: true,
      }),
    [scrollY],
  );

  return (
    <Sheet
      visible={visible}
      onClose={onClose}
      closeLabel={t('screens.models.closeDownloads')}
      variant="standard"
      testID="downloading-models-sheet"
    >
      <View style={styles.titleContainer}>
        <Text variant="h3" bold numberOfLines={1} style={styles.title}>
          {t('screens.models.downloadsTitle')}
        </Text>
        <Pressable
          onPress={onStopAllPress}
          hitSlop={8}
          accessibilityRole="button"
          accessibilityLabel={t('screens.models.stopDownload', {
            count: downloads.length,
          })}
          style={({ pressed }) => pressed && styles.pressed}
          testID="downloading-models-sheet-stop-all"
        >
          <Text variant="body1" bold style={{ color: colors.primary }}>
            {t('screens.models.stopAll')}
          </Text>
        </Pressable>
      </View>
      <View style={styles.scrollContainer}>
        <Animated.ScrollView
          style={styles.scrollContainer}
          contentContainerStyle={[
            styles.scrollContent,
            { paddingBottom: bottomClearance },
          ]}
          onScroll={handleScroll}
          scrollEventThrottle={16}
          showsVerticalScrollIndicator
        >
          {downloads.map(download => {
            const isInterrupted = interruptedIds.has(download.model.id);

            return (
              <ModelCard
                key={download.model.id}
                model={download.model}
                downloadProgress={modelDownloadProgress(download)}
                isDownloadInterrupted={isInterrupted}
                onPress={isInterrupted ? onResumePress : onStopPress}
              />
            );
          })}
        </Animated.ScrollView>
        <Animated.View
          pointerEvents="none"
          style={[styles.topFade, { opacity: topFadeOpacity }]}
        >
          <LinearGradient
            colors={[colors.surface, `${colors.surface}00`]}
            style={styles.topFadeGradient}
          />
        </Animated.View>
      </View>
    </Sheet>
  );
};
