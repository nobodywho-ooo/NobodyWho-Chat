import React, { use, useCallback, useEffect } from 'react';
import {
  ActivityIndicator,
  Alert,
  Platform,
  Pressable,
  ScrollView,
  View,
} from 'react-native';
import { useTranslation } from 'react-i18next';
import { useIsFocused } from 'expo-router';
import { useHeaderHeight } from 'expo-router/react-navigation';
import { BottomTabBarHeightContext } from 'expo-router/tabs';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  NativeForm,
  PlatformIcon,
  SpeechToTextPreferences,
  SpeechToTextSection,
  Text,
  TextToSpeechPreferences,
  TextToSpeechSection,
  EdgeGlow,
  useSharedGlow,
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
  useVoiceConversation,
  useVoiceLevels,
  type VoiceStatus,
} from './hooks';

import styles from './VoiceAssistantScreen.styles';

interface VoiceAssistantScreenProps {
  onOpenModels: () => void;
  showPreferences: boolean;
  onCanOpenPreferencesChange: (canOpen: boolean) => void;
}

const STOPPABLE_STATUSES: VoiceStatus[] = ['listening', 'speaking'];

const NOT_STOPPABLE_STATUSES: VoiceStatus[] = [
  'transcribing',
  'thinking',
  'synthesizing',
];

export const VoiceAssistantScreen: React.FC<VoiceAssistantScreenProps> = ({
  onOpenModels,
  showPreferences,
  onCanOpenPreferencesChange,
}) => {
  const { t } = useTranslation();
  const { colors } = useStyled();
  const insets = useSafeAreaInsets();
  const headerHeight = useHeaderHeight();
  const bottomInset = use(BottomTabBarHeightContext) ?? insets.bottom;

  const isFocused = useIsFocused();
  const glow = useSharedGlow(true, isFocused);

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
    onCanOpenPreferencesChange(canOpenPreferences);
  }, [canOpenPreferences, onCanOpenPreferencesChange]);

  useEffect(
    () => () => onCanOpenPreferencesChange(false),
    [onCanOpenPreferencesChange],
  );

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

  if (Platform.OS === 'ios' && showPreferences) {
    return (
      <View
        style={[styles.container, { backgroundColor: colors.surfaceSecondary }]}
      >
        <NativeForm>
          <TextToSpeechSection
            voice={assistantConfig.ttsVoice}
            language={assistantConfig.ttsLanguage}
            onChange={savePreference}
          />
          <SpeechToTextSection
            language={assistantConfig.sttLanguage}
            onChange={savePreference}
          />
        </NativeForm>
      </View>
    );
  }

  return (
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
        <View pointerEvents="none" style={styles.glowContainer}>
          <EdgeGlow
            levels={voiceLevels.levels}
            edge="top"
            paused={!isReady || !isFocused}
            opacity={glow.opacity}
            phase={glow.phase}
          />
        </View>
      )}

      {showPreferences ? (
        <ScrollView
          style={styles.preferencesContainer}
          contentContainerStyle={styles.preferencesContent}
        >
          <TextToSpeechPreferences
            style={styles.firstPreferencesBlock}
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
            </View>
          )}
        </>
      )}
    </View>
  );
};
