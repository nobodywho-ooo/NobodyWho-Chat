import React, { useMemo } from 'react';
import { View, type StyleProp, type ViewStyle } from 'react-native';
import { Picker, Section, Text as SwiftUIText } from '@expo/ui/swift-ui';
import { pickerStyle, tag } from '@expo/ui/swift-ui/modifiers';
import { useTranslation } from 'react-i18next';
import { AssistantConfig } from 'database';
import { ttsEngineForModel } from 'helpers';
import { useSlotModel, useStyled } from 'hooks';
import { ModelSlot } from 'types';

import { Accordion } from '../Accordion/Accordion';
import { SelectablePill } from '../SelectablePill/SelectablePill';
import { Text } from '../Text/Text';

import styles from './TextToSpeechPreferences.styles';

interface TextToSpeechPreferencesProps {
  voice?: string;
  language?: string;
  onChange: (patch: Partial<AssistantConfig>) => void;
  style?: StyleProp<ViewStyle>;
}

export const useTextToSpeechOptions = () => {
  const { t } = useTranslation();
  const currentTtsModel = useSlotModel(ModelSlot.tts);

  // Voice and language are load-time options every engine takes, but each in
  // its own vocabulary, and only what the in-use model actually offers can be
  // picked (see ttsEngine.ts). Either list can be empty — pocket-tts keeps its
  // voice states outside the model folder — so each section renders only when
  // there is something to choose from, and the whole block disappears when
  // neither has.
  const engine =
    currentTtsModel === undefined
      ? undefined
      : ttsEngineForModel(currentTtsModel);

  const voices = useMemo(
    () => (currentTtsModel && engine ? engine.voices(currentTtsModel) : []),
    [currentTtsModel, engine],
  );

  const languages = useMemo(
    () => (currentTtsModel && engine ? engine.languages(currentTtsModel) : []),
    [currentTtsModel, engine],
  );

  // Supertonic presets are M1…M5/F1…F5, which read as "Male 1"/"Female 3";
  // every other engine names its voices ("bf_emma"), so show the code as-is.
  const voiceLabel = (code: string) => {
    const index = code.slice(1);
    if (/^F\d+$/.test(code)) {
      return t('screens.customizeAssistant.voiceFemale', { index });
    }
    if (/^M\d+$/.test(code)) {
      return t('screens.customizeAssistant.voiceMale', { index });
    }
    return code;
  };

  return { voices, languages, voiceLabel };
};

export const TextToSpeechPreferences: React.FC<
  TextToSpeechPreferencesProps
> = ({ voice, language, onChange, style }) => {
  const { t } = useTranslation();
  const { colors } = useStyled();
  const { voices, languages, voiceLabel } = useTextToSpeechOptions();

  if (voices.length === 0 && languages.length === 0) {
    return null;
  }

  return (
    <Accordion
      title={t('screens.customizeAssistant.textToSpeech')}
      style={[styles.block, style]}
    >
      {voices.length > 0 && (
        <>
          <Text bold style={styles.sectionHeader}>
            {t('screens.customizeAssistant.voice')}
          </Text>
          <Text variant="body2" style={{ color: colors.onSurfaceVariant }}>
            {t('screens.customizeAssistant.voiceSubtitle')}
          </Text>
          <View style={styles.pillRow}>
            {voices.map(code => (
              <SelectablePill
                key={code}
                label={voiceLabel(code)}
                selected={code === voice}
                onPress={() => onChange({ ttsVoice: code })}
              />
            ))}
          </View>
        </>
      )}

      {languages.length > 0 && (
        <>
          <Text bold style={styles.sectionHeader}>
            {t('screens.customizeAssistant.language')}
          </Text>
          <Text variant="body2" style={{ color: colors.onSurfaceVariant }}>
            {t('screens.customizeAssistant.languageSubtitle')}
          </Text>
          <View style={styles.pillRow}>
            {languages.map(option => (
              <SelectablePill
                key={option.code}
                label={option.name}
                selected={option.code === language}
                onPress={() => onChange({ ttsLanguage: option.code })}
              />
            ))}
          </View>
        </>
      )}
    </Accordion>
  );
};

type TextToSpeechSectionProps = Omit<TextToSpeechPreferencesProps, 'style'>;

export const TextToSpeechSection: React.FC<TextToSpeechSectionProps> = ({
  voice,
  language,
  onChange,
}) => {
  const { t } = useTranslation();
  const { voices, languages, voiceLabel } = useTextToSpeechOptions();

  if (voices.length === 0 && languages.length === 0) {
    return null;
  }

  const footer = [
    voices.length > 0 && t('screens.customizeAssistant.voiceSubtitle'),
    languages.length > 0 && t('screens.customizeAssistant.languageSubtitle'),
  ]
    .filter(Boolean)
    .join(' ');

  return (
    <Section
      header={
        <SwiftUIText>
          {t('screens.customizeAssistant.textToSpeech')}
        </SwiftUIText>
      }
      footer={<SwiftUIText>{footer}</SwiftUIText>}
    >
      {voices.length > 0 && (
        <Picker
          label={t('screens.customizeAssistant.voice')}
          selection={voice ?? null}
          onSelectionChange={(code: string | null) =>
            code !== null && onChange({ ttsVoice: code })
          }
          modifiers={[pickerStyle('menu')]}
        >
          {voices.map(code => (
            <SwiftUIText key={code} modifiers={[tag(code)]}>
              {voiceLabel(code)}
            </SwiftUIText>
          ))}
        </Picker>
      )}
      {languages.length > 0 && (
        <Picker
          label={t('screens.customizeAssistant.language')}
          selection={language ?? null}
          onSelectionChange={(code: string | null) =>
            code !== null && onChange({ ttsLanguage: code })
          }
          modifiers={[pickerStyle('menu')]}
        >
          {languages.map(option => (
            <SwiftUIText key={option.code} modifiers={[tag(option.code)]}>
              {option.name}
            </SwiftUIText>
          ))}
        </Picker>
      )}
    </Section>
  );
};
