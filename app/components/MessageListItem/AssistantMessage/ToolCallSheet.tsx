import React from 'react';
import { useTranslation } from 'react-i18next';
import { useStyled } from 'hooks';

import { SheetScrollView } from '../../Sheet/SheetScrollView';
import { FloatingSheet } from '../../Sheet/FloatingSheet';
import { Text } from '../../Text/Text';

import styles from './ToolCallSheet.styles';

const prettyArguments = (args: Record<string, unknown>): string => {
  try {
    return JSON.stringify(args, null, 2);
  } catch {
    return String(args);
  }
};

interface ToolCallSheetProps {
  name: string;
  arguments: Record<string, unknown>;
  result: string;
  visible: boolean;
  onClose: () => void;
}

export const ToolCallSheet: React.FC<ToolCallSheetProps> = ({
  name,
  arguments: callArguments,
  result,
  visible,
  onClose,
}) => {
  const { t } = useTranslation();
  const { colors } = useStyled();

  return (
    <FloatingSheet
      visible={visible}
      onClose={onClose}
      title={name}
      closeLabel={t('components.messageListItem.closeToolCalls')}
      testID="tool-call-sheet"
    >
      <SheetScrollView contentContainerStyle={styles.scrollContent}>
        <Text
          variant="caption"
          style={[styles.sectionLabel, { color: colors.onSurfaceVariant }]}
        >
          {t('components.messageListItem.toolArguments')}
        </Text>
        <Text style={[styles.code, { color: colors.onSurface }]}>
          {prettyArguments(callArguments)}
        </Text>

        <Text
          variant="caption"
          style={[styles.sectionLabel, { color: colors.onSurfaceVariant }]}
        >
          {t('components.messageListItem.toolResult')}
        </Text>
        <Text style={[styles.code, { color: colors.onSurface }]}>{result}</Text>
      </SheetScrollView>
    </FloatingSheet>
  );
};
