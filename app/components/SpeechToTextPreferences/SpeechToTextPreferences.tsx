import React from 'react';
import { View } from 'react-native';
import { Picker, Section, Text as SwiftUIText } from '@expo/ui/swift-ui';
import { pickerStyle, tag } from '@expo/ui/swift-ui/modifiers';
import { useTranslation } from 'react-i18next';
import { AssistantConfig } from 'database';
import { STT_LANGUAGE_OPTIONS } from 'helpers';
import { useSlotModel, useStyled } from 'hooks';
import { ModelSlot } from 'types';

import { Accordion } from '../Accordion/Accordion';
import { SelectablePill } from '../SelectablePill/SelectablePill';
import { Text } from '../Text/Text';

import styles from './SpeechToTextPreferences.styles';

interface SpeechToTextPreferencesProps {
  language?: string;
  onChange: (patch: Partial<AssistantConfig>) => void;
}

export const SpeechToTextPreferences: React.FC<
  SpeechToTextPreferencesProps
> = ({ language, onChange }) => {
  const { t } = useTranslation();
  const { colors } = useStyled();
  const currentSttModel = useSlotModel(ModelSlot.stt);

  if (currentSttModel === undefined) {
    return null;
  }

  return (
    <Accordion
      title={t('screens.customizeAssistant.speechToText')}
      style={styles.block}
    >
      <Text bold style={styles.sectionHeader}>
        {t('screens.customizeAssistant.sttLanguage')}
      </Text>
      <Text variant="body2" style={{ color: colors.onSurfaceVariant }}>
        {t('screens.customizeAssistant.sttLanguageSubtitle')}
      </Text>
      <View style={styles.pillRow}>
        <SelectablePill
          label={t('screens.customizeAssistant.sttLanguageAutomatic')}
          selected={language === undefined}
          onPress={() => onChange({ sttLanguage: undefined })}
        />
        {STT_LANGUAGE_OPTIONS.map(option => (
          <SelectablePill
            key={option.code}
            label={option.name}
            selected={option.code === language}
            onPress={() => onChange({ sttLanguage: option.code })}
          />
        ))}
      </View>
    </Accordion>
  );
};

const AUTOMATIC = '';

export const SpeechToTextSection: React.FC<SpeechToTextPreferencesProps> = ({
  language,
  onChange,
}) => {
  const { t } = useTranslation();
  const currentSttModel = useSlotModel(ModelSlot.stt);

  if (currentSttModel === undefined) {
    return null;
  }

  return (
    <Section
      header={
        <SwiftUIText>
          {t('screens.customizeAssistant.speechToText')}
        </SwiftUIText>
      }
      footer={
        <SwiftUIText>
          {t('screens.customizeAssistant.sttLanguageSubtitle')}
        </SwiftUIText>
      }
    >
      <Picker
        label={t('screens.customizeAssistant.sttLanguage')}
        selection={language ?? AUTOMATIC}
        onSelectionChange={(code: string) =>
          onChange({ sttLanguage: code === AUTOMATIC ? undefined : code })
        }
        modifiers={[pickerStyle('menu')]}
      >
        <SwiftUIText modifiers={[tag(AUTOMATIC)]}>
          {t('screens.customizeAssistant.sttLanguageAutomatic')}
        </SwiftUIText>
        {STT_LANGUAGE_OPTIONS.map(option => (
          <SwiftUIText
            key={option.code}
            modifiers={[tag(option.code ?? AUTOMATIC)]}
          >
            {option.name}
          </SwiftUIText>
        ))}
      </Picker>
    </Section>
  );
};
