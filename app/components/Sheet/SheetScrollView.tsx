import React, { ReactNode } from 'react';
import {
  ScrollView,
  StyleProp,
  ViewStyle,
  useWindowDimensions,
} from 'react-native';

const MAX_HEIGHT_RATIO = 0.6;

interface SheetScrollViewProps {
  contentContainerStyle?: StyleProp<ViewStyle>;
  children: ReactNode;
}

export const SheetScrollView: React.FC<SheetScrollViewProps> = ({
  contentContainerStyle,
  children,
}) => {
  const { height } = useWindowDimensions();

  return (
    <ScrollView
      style={{ maxHeight: height * MAX_HEIGHT_RATIO }}
      contentContainerStyle={contentContainerStyle}
      showsVerticalScrollIndicator
    >
      {children}
    </ScrollView>
  );
};
