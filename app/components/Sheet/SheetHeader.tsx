import React from 'react';
import { Pressable, View } from 'react-native';
import { useStyled } from 'hooks';

import { PlatformIcon } from '../PlatformIcon/PlatformIcon';
import { Text } from '../Text/Text';

import styles from './SheetHeader.styles';

interface SheetHeaderProps {
  title: string;
  onClose: () => void;
  closeLabel: string;
  closeTestID?: string;
}

const CLOSE_ICON_SIZE = 22;
const MIN_TITLE_SCALE = 0.7;

export const SheetHeader: React.FC<SheetHeaderProps> = ({
  title,
  onClose,
  closeLabel,
  closeTestID,
}) => {
  const { colors } = useStyled();

  return (
    <View style={styles.row}>
      <Text
        variant="h3"
        bold
        numberOfLines={1}
        adjustsFontSizeToFit
        minimumFontScale={MIN_TITLE_SCALE}
        style={styles.title}
      >
        {title}
      </Text>
      <Pressable
        onPress={onClose}
        hitSlop={12}
        accessibilityRole="button"
        accessibilityLabel={closeLabel}
        testID={closeTestID}
        style={({ pressed }) => pressed && styles.pressed}
      >
        <PlatformIcon
          iosIconName="xmark"
          androidIconName="close"
          size={CLOSE_ICON_SIZE}
          color={colors.onSurface}
        />
      </Pressable>
    </View>
  );
};
