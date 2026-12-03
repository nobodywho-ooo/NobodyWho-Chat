import React, { use, useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Pressable,
  ScrollView,
  View,
} from 'react-native';
import { useTranslation } from 'react-i18next';
import { useIsFocused } from 'expo-router';
import { useHeaderHeight } from 'expo-router/react-navigation';
import { BottomTabBarHeightContext } from 'expo-router/tabs';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Animated, {
  interpolate,
  useAnimatedStyle,
  useReducedMotion,
} from 'react-native-reanimated';
import {
  GlassVisibleOnFocus,
  IconButton,
  iconButtonSize,
  PlatformIcon,
  SpeechToTextPreferences,
  Text,
  TextToSpeechPreferences,
  EdgeGlow,
} from 'components';
import {
  AssistantConfig,
  DEFAULT_ASSISTANT_CONFIG,
  getAppState,
  setAppState,
} from 'database';
import { useAppState, useStyled } from 'hooks';
import { haptics } from 'helpers';

import { VoiceSetup } from './components';
import {
  useFocusBloom,
  useVoiceConversation,
  useVoiceLevels,
  type VoiceStatus,
} from './hooks';

import styles from './VoiceAssistantScreen.styles';

interface VoiceAssistantScreenProps {
  onOpenModels: () => void;
}

// How far down the glow starts as the tab comes in, as a fraction of its
// height: it then blooms down from the top of the screen.
const BLOOM_START_SCALE = 0.35;

// The tab's fade in (bottom tabs' FadeSpec): glass only shows if it's set up
// once the screen is opaque.
const TAB_FADE_MS = 150;

const STOPPABLE_STATUSES: VoiceStatus[] = ['listening', 'speaking'];

const NOT_STOPPABLE_STATUSES: VoiceStatus[] = [
  'transcribing',
  'thinking',
  'synthesizing',
];

export const VoiceAssistantScreen: React.FC<VoiceAssistantScreenProps> = ({
  onOpenModels,
}) => {
  const { t } = useTranslation();
  const { colors } = useStyled();
  const insets = useSafeAreaInsets();
  const headerHeight = useHeaderHeight();
  // The tab bar floats over the bottom of the screen.
  const bottomInset = use(BottomTabBarHeightContext) ?? insets.bottom;
  const reducedMotion = useReducedMotion();

  // The voice tab: listening, the mic and the voice engines only run while it's
  // the one on screen.
  const isFocused = useIsFocused();
  const bloom = useFocusBloom(isFocused);

  const bloomStyle = useAnimatedStyle(() => ({
    transform: [
      {
        scaleY: reducedMotion
          ? 1
          : interpolate(bloom.get(), [0, 1], [BLOOM_START_SCALE, 1]),
      },
    ],
  }));

  const [showPreferences, setShowPreferences] = useState(false);

  const assistantConfig =
    useAppState().assistantConfig ?? DEFAULT_ASSISTANT_CONFIG;

  const savePreference = useCallback((patch: Partial<AssistantConfig>) => {
    setAppState({
      assistantConfig: {
        ...(getAppState().assistantConfig ?? DEFAULT_ASSISTANT_CONFIG),
        ...patch,
      },
    });
  }, []);

  const voiceLevels = useVoiceLevels({ active: isFocused });
  const { status, voiceAssistantStatus, isBusy, hasAnswered, toggle } =
    useVoiceConversation({
      voiceLevels,
      active: isFocused,
      onPermissionDenied: () =>
        Alert.alert(
          t('components.inputBar.microphoneDeniedTitle'),
          t('components.inputBar.microphoneDeniedMessage'),
        ),
    });

  const isReady = status !== 'unavailable';
  const isStoppable = STOPPABLE_STATUSES.includes(status);
  const isProcessing = NOT_STOPPABLE_STATUSES.includes(status);

  const canOpenPreferences = status === 'idle' && !hasAnswered;

  useEffect(() => {
    if (!canOpenPreferences) {
      setShowPreferences(false);
    }
  }, [canOpenPreferences]);

  const accessibilityLabel = isStoppable
    ? t('screens.voiceAssistant.stop')
    : t('screens.voiceAssistant.start');

  const micButtonColor = isStoppable
    ? colors.ctaContentSecondary
    : colors.ctaContentPrimary;
  const micButtonBackgroundColorStyle = {
    backgroundColor: isStoppable
      ? colors.ctaSurfaceSecondary
      : colors.ctaSurfacePrimary,
  };

  const preferencesButton = canOpenPreferences ? (
    <IconButton
      icon={{ iosIconName: 'gearshape', androidIconName: 'settings' }}
      accessibilityLabel={t('screens.voiceAssistant.preferences')}
      onPress={() => setShowPreferences(true)}
    />
  ) : (
    <View style={{ width: iconButtonSize() }} />
  );

  return (
    <GlassVisibleOnFocus delay={TAB_FADE_MS}>
      <View
        style={[
          styles.container,
          {
            backgroundColor: colors.surface,
            paddingTop: headerHeight,
            paddingBottom: bottomInset,
            paddingLeft: insets.left,
            paddingRight: insets.right,
          },
        ]}
      >
        {!showPreferences && (
          <Animated.View
            pointerEvents="none"
            style={[styles.bloomContainer, bloomStyle]}
          >
            <EdgeGlow
              levels={voiceLevels.levels}
              edge="top"
              paused={!isReady || !isFocused}
              opacity={bloom}
            />
          </Animated.View>
        )}

        {showPreferences && (
          <View style={styles.headerContainer}>
            <IconButton
              icon={{ iosIconName: 'xmark', androidIconName: 'close' }}
              accessibilityLabel={t('screens.voiceAssistant.close')}
              onPress={() => setShowPreferences(false)}
            />
            <Text
              variant="h3"
              bold
              numberOfLines={1}
              style={styles.headerTitle}
            >
              {t('screens.voiceAssistant.preferences')}
            </Text>
            <View style={{ width: iconButtonSize() }} />
          </View>
        )}

        {showPreferences ? (
          <ScrollView
            style={styles.preferencesContainer}
            contentContainerStyle={styles.preferencesContent}
          >
            <TextToSpeechPreferences
              voice={assistantConfig.ttsVoice}
              language={assistantConfig.ttsLanguage}
              onChange={savePreference}
            />

            <SpeechToTextPreferences
              language={assistantConfig.sttLanguage}
              onChange={savePreference}
            />
          </ScrollView>
        ) : (
          <>
            <View style={styles.bodyContainer}>
              {isReady ? (
                <View style={styles.captionsContainer}>
                  <Text variant="body1" bold style={styles.statusText}>
                    {t(`screens.voiceAssistant.status.${status}`)}
                  </Text>
                </View>
              ) : (
                <VoiceSetup
                  status={voiceAssistantStatus}
                  onOpenModels={onOpenModels}
                />
              )}
            </View>

            {isReady && (
              <View style={styles.actionContainer}>
                {preferencesButton}
                {isProcessing ? (
                  <View style={styles.buttonContainer}>
                    <ActivityIndicator size="large" />
                  </View>
                ) : (
                  <Pressable
                    onPress={() => {
                      haptics.medium();
                      toggle();
                    }}
                    accessibilityRole="button"
                    accessibilityState={{ busy: isBusy }}
                    accessibilityLabel={accessibilityLabel}
                    style={[
                      styles.buttonContainer,
                      micButtonBackgroundColorStyle,
                    ]}
                  >
                    <PlatformIcon
                      iosIconName={isStoppable ? 'stop.fill' : 'mic.fill'}
                      androidIconName={isStoppable ? 'stop' : 'mic'}
                      size={30}
                      color={micButtonColor}
                    />
                  </Pressable>
                )}
                <View style={{ width: iconButtonSize() }} />
              </View>
            )}
          </>
        )}
      </View>
    </GlassVisibleOnFocus>
  );
};
