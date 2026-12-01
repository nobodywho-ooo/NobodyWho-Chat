import React, { ReactNode } from 'react';
import { View } from 'react-native';

import { Sheet } from './Sheet';
import { SheetHeader } from './SheetHeader';

import styles from './FloatingSheet.styles';

interface FloatingSheetProps {
  visible: boolean;
  onClose: () => void;
  title: string;
  closeLabel: string;
  testID?: string;
  children: ReactNode;
}

export const FloatingSheet: React.FC<FloatingSheetProps> = ({
  visible,
  onClose,
  title,
  closeLabel,
  testID,
  children,
}) => (
  <Sheet
    visible={visible}
    onClose={onClose}
    closeLabel={closeLabel}
    testID={testID}
  >
    <View style={styles.container}>
      <SheetHeader
        title={title}
        onClose={onClose}
        closeLabel={closeLabel}
        closeTestID={testID && `${testID}-close`}
      />
      {children}
    </View>
  </Sheet>
);
