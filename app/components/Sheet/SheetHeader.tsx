import React from 'react';
import { View } from 'react-native';

import { IconButton } from '../IconButton/IconButton';
import { Text } from '../Text/Text';

import styles from './SheetHeader.styles';

interface SheetHeaderProps {
  title: string;
  onClose: () => void;
  closeLabel: string;
  closeTestID?: string;
}

export const SheetHeader: React.FC<SheetHeaderProps> = ({
  title,
  onClose,
  closeLabel,
  closeTestID,
}) => (
  <View style={styles.row}>
    <Text variant="h3" bold style={styles.title}>
      {title}
    </Text>
    <IconButton
      icon={{ iosIconName: 'xmark', androidIconName: 'close' }}
      onPress={onClose}
      accessibilityRole="button"
      accessibilityLabel={closeLabel}
      testID={closeTestID}
    />
  </View>
);
