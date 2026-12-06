import React from 'react';
import { Section, Text, VStack } from '@expo/ui/swift-ui';
import {
  font,
  foregroundStyle,
  frame,
  padding,
} from '@expo/ui/swift-ui/modifiers';
import { NativeForm, NativeFormRow } from 'components';

import type { SettingsSection } from '../../SettingsScreen.types';

interface SettingsFormProps {
  sections: readonly SettingsSection[];
  footerTitle: string;
  footerSubtitle: string;
}

export const SettingsForm: React.FC<SettingsFormProps> = ({
  sections,
  footerTitle,
  footerSubtitle,
}) => (
  <NativeForm>
    {sections.map((section, index) => (
      <Section
        key={section.key}
        header={<Text>{section.title}</Text>}
        footer={
          index === sections.length - 1 ? (
            <VStack
              spacing={4}
              modifiers={[frame({ maxWidth: Infinity }), padding({ top: 32 })]}
            >
              <Text
                modifiers={[
                  font({ textStyle: 'headline' }),
                  foregroundStyle('primary'),
                ]}
              >
                {footerTitle}
              </Text>
              <Text
                modifiers={[
                  font({ textStyle: 'footnote' }),
                  foregroundStyle('secondary'),
                ]}
              >
                {footerSubtitle}
              </Text>
            </VStack>
          ) : undefined
        }
      >
        {section.rows.map(row => (
          <NativeFormRow
            key={row.key}
            title={row.title}
            onPress={row.onPress}
          />
        ))}
      </Section>
    ))}
  </NativeForm>
);
