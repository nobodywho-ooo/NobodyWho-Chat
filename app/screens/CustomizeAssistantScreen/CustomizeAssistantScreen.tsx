import React, {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { Platform, Switch, TextInput, View } from 'react-native';
import { useTranslation } from 'react-i18next';
import {
  AssistantConfig,
  DEFAULT_ASSISTANT_CONFIG,
  getAppState,
  setAppState,
} from 'database';
import { useAppState, useStyled } from 'hooks';
import {
  HeaderScrollView,
  IconButton,
  Slider,
  SpeechToTextPreferences,
  Text,
  TextToSpeechPreferences,
} from 'components';
import { Spacings } from 'style';

import { CustomizeAssistantForm } from './components/CustomizeAssistantForm/CustomizeAssistantForm';
import {
  TEMPERATURE_MAX,
  TEMPERATURE_MIN,
  TEMPERATURE_STEP,
  TOKENS_MAX,
  TOKENS_MIN,
  TOKENS_STEP,
} from './CustomizeAssistantScreen.constants';
import styles from './CustomizeAssistantScreen.styles';

export {
  TEMPERATURE_MAX,
  TEMPERATURE_MIN,
  TEMPERATURE_STEP,
  TOKENS_MAX,
  TOKENS_MIN,
  TOKENS_STEP,
};

export const CustomizeAssistantScreen: React.FC = () => {
  const { t } = useTranslation();
  const { colors } = useStyled();

  const { assistantConfig: stored = DEFAULT_ASSISTANT_CONFIG } = useAppState();

  // Edits on screen but not saved yet: a slider mid-drag, a prompt being typed,
  // the max-tokens steps. Kept apart from the stored config rather than in a
  // copy of it, so what others write to that config while this screen is open
  // (the chat's thinking switch, a newly selected voice model's defaults)
  // shows here and is never written back over.
  const [pending, setPending] = useState<Partial<AssistantConfig>>({});
  const pendingRef = useRef(pending);
  pendingRef.current = pending;

  const config = useMemo(() => ({ ...stored, ...pending }), [stored, pending]);

  const setLocal = useCallback((patch: Partial<AssistantConfig>) => {
    setPending(current => ({ ...current, ...patch }));
  }, []);

  // Saves the pending edits plus `patch` over the config as stored now.
  const savePreference = useCallback((patch: Partial<AssistantConfig>) => {
    const edits = { ...pendingRef.current, ...patch };

    pendingRef.current = {};
    setPending({});

    if (Object.keys(edits).length === 0) {
      return;
    }

    setAppState({
      assistantConfig: {
        ...(getAppState().assistantConfig ?? DEFAULT_ASSISTANT_CONFIG),
        ...edits,
      },
    });
  }, []);

  // Closing the screen mid-edit must not lose the pending changes. It's also
  // when the max tokens are saved: each saved step reloads the chat model, so
  // they're applied once, after the last.
  useEffect(() => () => savePreference({}), [savePreference]);

  if (Platform.OS === 'ios') {
    return (
      <CustomizeAssistantForm
        config={config}
        setLocal={setLocal}
        savePreference={savePreference}
      />
    );
  }

  const switchColors = {
    trackColor: { true: colors.primary },
    thumbColor: '#FFFFFF',
  };

  return (
    <HeaderScrollView
      style={[styles.container, { backgroundColor: colors.surface }]}
      contentContainerStyle={[styles.content, { paddingBottom: Spacings.xl }]}
      keyboardShouldPersistTaps="handled"
    >
      <Text bold>{t('screens.customizeAssistant.temperature')}</Text>
      <Text variant="body2" style={{ color: colors.onSurfaceVariant }}>
        {t('screens.customizeAssistant.temperatureSubtitle')}
      </Text>
      <View style={styles.sliderRowContainer}>
        <View style={styles.sliderContainer}>
          <Slider
            value={config.temperature}
            minimumValue={TEMPERATURE_MIN}
            maximumValue={TEMPERATURE_MAX}
            step={TEMPERATURE_STEP}
            onValueChange={temperature => setLocal({ temperature })}
            onSlidingComplete={temperature => savePreference({ temperature })}
          />
        </View>
        <Text bold style={styles.sliderValue}>
          {config.temperature.toFixed(1)}
        </Text>
      </View>

      <Text bold style={styles.sectionHeader}>
        {t('screens.customizeAssistant.systemPrompt')}
      </Text>
      <Text variant="body2" style={{ color: colors.onSurfaceVariant }}>
        {t('screens.customizeAssistant.systemPromptSubtitle')}
      </Text>
      <TextInput
        style={[
          styles.systemPromptInput,
          { borderColor: colors.border, color: colors.onSurface },
        ]}
        multiline
        value={config.systemPrompt}
        placeholder={t('screens.customizeAssistant.systemPromptPlaceholder')}
        placeholderTextColor={colors.onSurfaceVariant}
        onChangeText={systemPrompt => setLocal({ systemPrompt })}
        onEndEditing={() => savePreference({})}
      />

      <View style={styles.switchRowContainer}>
        <View style={styles.switchLabel}>
          <Text bold>{t('screens.customizeAssistant.thinking')}</Text>
          <Text variant="body2" style={{ color: colors.onSurfaceVariant }}>
            {t('screens.customizeAssistant.thinkingSubtitle')}
          </Text>
        </View>
        <View style={styles.switchContainer}>
          <Switch
            {...switchColors}
            value={config.thinking}
            onValueChange={thinking => savePreference({ thinking })}
          />
        </View>
      </View>

      <View style={styles.switchRowContainer}>
        <View style={styles.switchLabel}>
          <Text bold>{t('screens.customizeAssistant.toolCalling')}</Text>
          <Text variant="body2" style={{ color: colors.onSurfaceVariant }}>
            {t('screens.customizeAssistant.toolCallingSubtitle', {
              tag: t('components.modelCard.tags.agentic'),
            })}
          </Text>
        </View>
        <View style={styles.switchContainer}>
          <Switch
            {...switchColors}
            value={config.toolCalling}
            onValueChange={toolCalling => savePreference({ toolCalling })}
          />
        </View>
      </View>

      <View style={styles.switchRowContainer}>
        <View style={styles.switchLabel}>
          <Text bold>{t('screens.customizeAssistant.messageStarters')}</Text>
          <Text variant="body2" style={{ color: colors.onSurfaceVariant }}>
            {t('screens.customizeAssistant.messageStartersSubtitle')}
          </Text>
        </View>
        <View style={styles.switchContainer}>
          <Switch
            {...switchColors}
            value={config.messageStarters}
            onValueChange={messageStarters =>
              savePreference({ messageStarters })
            }
            testID="message-starters-switch"
          />
        </View>
      </View>

      <View style={styles.tokenRowContainer}>
        <View style={styles.tokenLabel}>
          <Text bold>{t('screens.customizeAssistant.maxTokens')}</Text>
          <Text variant="body2" style={{ color: colors.onSurfaceVariant }}>
            {t('screens.customizeAssistant.maxTokensSubtitle')}
          </Text>
        </View>
        <View style={styles.stepperContainer}>
          <IconButton
            icon={{ iosIconName: 'minus', androidIconName: 'remove' }}
            compact
            accessibilityLabel={t(
              'screens.customizeAssistant.decreaseMaxTokens',
            )}
            disabled={config.contextSize <= TOKENS_MIN}
            color={
              config.contextSize <= TOKENS_MIN
                ? colors.onSurfaceDisabled
                : colors.onSurface
            }
            onPress={() =>
              setLocal({
                contextSize: Math.max(
                  config.contextSize - TOKENS_STEP,
                  TOKENS_MIN,
                ),
              })
            }
          />
          <Text bold style={styles.stepperValue}>
            {config.contextSize}
          </Text>
          <IconButton
            icon={{ iosIconName: 'plus', androidIconName: 'add' }}
            compact
            accessibilityLabel={t(
              'screens.customizeAssistant.increaseMaxTokens',
            )}
            disabled={config.contextSize >= TOKENS_MAX}
            color={
              config.contextSize >= TOKENS_MAX
                ? colors.onSurfaceDisabled
                : colors.onSurface
            }
            onPress={() =>
              setLocal({
                contextSize: Math.min(
                  config.contextSize + TOKENS_STEP,
                  TOKENS_MAX,
                ),
              })
            }
          />
        </View>
      </View>

      <TextToSpeechPreferences
        voice={config.ttsVoice}
        language={config.ttsLanguage}
        onChange={savePreference}
      />

      <SpeechToTextPreferences
        language={config.sttLanguage}
        onChange={savePreference}
      />
    </HeaderScrollView>
  );
};
