import React from 'react';
import { useTranslation } from 'react-i18next';
import {
  HStack,
  LabeledContent,
  Section,
  Slider,
  Stepper,
  Text,
  TextField,
  Toggle,
  useNativeState,
} from '@expo/ui/swift-ui';
import {
  labelsHidden,
  lineLimit,
  monospacedDigit,
} from '@expo/ui/swift-ui/modifiers';
import { AssistantConfig } from 'database';
import {
  NativeForm,
  SpeechToTextSection,
  TextToSpeechSection,
} from 'components';

import {
  TEMPERATURE_MAX,
  TEMPERATURE_MIN,
  TEMPERATURE_STEP,
  TOKENS_MAX,
  TOKENS_MIN,
  TOKENS_STEP,
} from '../../CustomizeAssistantScreen.constants';

interface CustomizeAssistantFormProps {
  config: AssistantConfig;
  setLocal: (patch: Partial<AssistantConfig>) => void;
  savePreference: (patch: Partial<AssistantConfig>) => void;
}

const Footer: React.FC<{ children: string }> = ({ children }) => (
  <Text>{children}</Text>
);

export const CustomizeAssistantForm: React.FC<CustomizeAssistantFormProps> = ({
  config,
  setLocal,
  savePreference,
}) => {
  const { t } = useTranslation();
  const systemPrompt = useNativeState(config.systemPrompt);

  const toggle = (
    key: 'thinking' | 'toolCalling' | 'messageStarters',
    footer: string,
  ) => (
    <Section footer={<Footer>{footer}</Footer>}>
      <Toggle
        label={t(`screens.customizeAssistant.${key}`)}
        isOn={config[key]}
        onIsOnChange={isOn => savePreference({ [key]: isOn })}
      />
    </Section>
  );

  return (
    <NativeForm>
      <Section
        footer={
          <Footer>{t('screens.customizeAssistant.temperatureSubtitle')}</Footer>
        }
      >
        <LabeledContent label={t('screens.customizeAssistant.temperature')}>
          <Text modifiers={[monospacedDigit()]}>
            {config.temperature.toFixed(1)}
          </Text>
        </LabeledContent>
        <Slider
          value={config.temperature}
          min={TEMPERATURE_MIN}
          max={TEMPERATURE_MAX}
          step={TEMPERATURE_STEP}
          onValueChange={temperature => setLocal({ temperature })}
          onEditingChanged={editing => !editing && savePreference({})}
        />
      </Section>

      <Section
        header={<Text>{t('screens.customizeAssistant.systemPrompt')}</Text>}
        footer={
          <Footer>
            {t('screens.customizeAssistant.systemPromptSubtitle')}
          </Footer>
        }
      >
        <TextField
          text={systemPrompt}
          axis="vertical"
          placeholder={t('screens.customizeAssistant.systemPromptPlaceholder')}
          onTextChange={text => setLocal({ systemPrompt: text })}
          onFocusChange={focused => !focused && savePreference({})}
          modifiers={[lineLimit({ min: 4, max: 12 })]}
        />
      </Section>

      {toggle('thinking', t('screens.customizeAssistant.thinkingSubtitle'))}
      {toggle(
        'toolCalling',
        t('screens.customizeAssistant.toolCallingSubtitle', {
          tag: t('components.modelCard.tags.agentic'),
        }),
      )}
      {toggle(
        'messageStarters',
        t('screens.customizeAssistant.messageStartersSubtitle'),
      )}

      <Section
        footer={
          <Footer>{t('screens.customizeAssistant.maxTokensSubtitle')}</Footer>
        }
      >
        <LabeledContent label={t('screens.customizeAssistant.maxTokens')}>
          <HStack spacing={12}>
            <Text modifiers={[monospacedDigit()]}>
              {String(config.contextSize)}
            </Text>
            <Stepper
              label={t('screens.customizeAssistant.maxTokens')}
              value={config.contextSize}
              min={TOKENS_MIN}
              max={TOKENS_MAX}
              step={TOKENS_STEP}
              onValueChange={contextSize => savePreference({ contextSize })}
              modifiers={[labelsHidden()]}
            />
          </HStack>
        </LabeledContent>
      </Section>

      <TextToSpeechSection
        voice={config.ttsVoice}
        language={config.ttsLanguage}
        onChange={savePreference}
      />
      <SpeechToTextSection
        language={config.sttLanguage}
        onChange={savePreference}
      />
    </NativeForm>
  );
};
