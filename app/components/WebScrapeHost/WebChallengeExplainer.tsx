import React from 'react';
import { View } from 'react-native';
import { useTranslation } from 'react-i18next';
import { useStyled } from 'hooks';

import { Button } from '../Button/Button';
import { FloatingSheet } from '../Sheet/FloatingSheet';
import { Text } from '../Text/Text';

import styles from './WebChallengeExplainer.styles';

interface WebChallengeExplainerProps {
  visible: boolean;
  onContinue: () => void;
  onSkip: () => void;
}

export const WebChallengeExplainer: React.FC<WebChallengeExplainerProps> = ({
  visible,
  onContinue,
  onSkip,
}) => {
  const { t } = useTranslation();
  const { colors } = useStyled();

  return (
    <FloatingSheet
      visible={visible}
      onClose={onSkip}
      title={t('components.webChallenge.title')}
      closeLabel={t('components.webChallenge.skip')}
      testID="web-challenge-explainer"
    >
      <View style={styles.textContainer}>
        <Text variant="body1" style={{ color: colors.onSurfaceVariant }}>
          {t('components.webChallenge.why')}
        </Text>
        <Text variant="body2" style={{ color: colors.onSurfaceVariant }}>
          {t('components.webChallenge.privacy')}
        </Text>
      </View>
      <View style={styles.actionsContainer}>
        <Button
          title={t('components.webChallenge.continue')}
          onPress={onContinue}
          testID="web-challenge-explainer-continue"
        />
        <Button
          variant="outline"
          title={t('components.webChallenge.skip')}
          onPress={onSkip}
          testID="web-challenge-explainer-skip"
        />
      </View>
    </FloatingSheet>
  );
};
