import React, { useCallback, useMemo, useRef } from 'react';
import { Animated, View } from 'react-native';
import LinearGradient from 'react-native-linear-gradient';
import { useTranslation } from 'react-i18next';
import { StreamdownText } from 'react-native-streamdown';
import { EnrichedMarkdownText } from 'react-native-enriched-markdown';
import {
  getMarkdownStyle,
  openExternalUrl,
  splitStreamingMarkdown,
} from 'helpers';
import { useStyled, useThemeMode } from 'hooks';

import { PlatformIcon } from '../../PlatformIcon/PlatformIcon';
import { Sheet, useSheetBottomClearance } from '../../Sheet/Sheet';
import { Text, fontSizes } from '../../Text/Text';

import styles, { TOP_FADE_HEIGHT } from './ThinkingSheet.styles';

// A finished block of the reasoning never changes again, so it draws once.
const FinishedBlock = React.memo(EnrichedMarkdownText);

interface ThinkingSheetProps {
  thinking: string | null;
  active?: boolean;
  onClose: () => void;
}

export const ThinkingSheet: React.FC<ThinkingSheetProps> = ({
  thinking,
  active = false,
  onClose,
}) => {
  const { t } = useTranslation();
  const { colors } = useStyled();
  const { isDarkMode } = useThemeMode();
  const bottomClearance = useSheetBottomClearance();

  // The top fade under the title shows only once the text scrolls under it,
  // so at rest it never dims the reasoning's first line.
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

  // Kept while the sheet slides away after the reasoning is cleared.
  const shownThinking = useRef(thinking);
  if (thinking !== null) {
    shownThinking.current = thinking;
  }
  const reasoning = shownThinking.current;

  // While the model reasons, a flush only ever changes the last block. Drawing
  // the finished blocks apart keeps each flush to that block, instead of
  // repairing, parsing and laying out the whole reasoning again.
  const blocks = useMemo(
    () =>
      active && reasoning !== null ? splitStreamingMarkdown(reasoning) : null,
    [active, reasoning],
  );

  const markdownStyle = useMemo(
    () => getMarkdownStyle(isDarkMode, colors.onSurface),
    [isDarkMode, colors.onSurface],
  );

  const handleLinkPress = useCallback(({ url }: { url: string }) => {
    openExternalUrl(url);
  }, []);

  return (
    <Sheet
      visible={thinking !== null}
      onClose={onClose}
      closeLabel={t('components.messageListItem.closeThinking')}
      variant="standard"
      height="60%"
      testID="thinking-sheet"
    >
      <View style={styles.titleContainer}>
        <PlatformIcon
          iosIconName="brain"
          androidIconName="psychology"
          size={fontSizes.h3}
          color={colors.onSurface}
        />
        <Text variant="h3" bold numberOfLines={1} style={styles.title}>
          {t('components.messageListItem.thinkingTitle')}
        </Text>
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
          {blocks === null && reasoning !== null && (
            <EnrichedMarkdownText
              containerStyle={styles.content}
              markdown={reasoning}
              markdownStyle={markdownStyle}
              onLinkPress={handleLinkPress}
            />
          )}
          {blocks?.map((block, index) =>
            index < blocks.length - 1 ? (
              <FinishedBlock
                key={index}
                // Its bottom margin is the gap to the next block, as it would
                // be within one text.
                allowTrailingMargin
                containerStyle={styles.content}
                markdown={block}
                markdownStyle={markdownStyle}
                onLinkPress={handleLinkPress}
              />
            ) : (
              <StreamdownText
                key={index}
                containerStyle={styles.content}
                markdown={block}
                markdownStyle={markdownStyle}
                onLinkPress={handleLinkPress}
                // Text replaced every flush cannot hold a selection, and a
                // constant value spares the native view a toggle per flush
                // (on Android, a full reset of its text).
                selectable={false}
              />
            ),
          )}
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
