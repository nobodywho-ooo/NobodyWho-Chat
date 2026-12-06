import React from 'react';
import { StyleSheet, View } from 'react-native';
import { useHeaderHeight } from 'expo-router/react-navigation';
import {
  Button,
  Form,
  HStack,
  Host,
  Image,
  Label,
  Spacer,
  Text,
} from '@expo/ui/swift-ui';
import {
  background,
  font,
  foregroundStyle,
  scrollContentBackground,
} from '@expo/ui/swift-ui/modifiers';
import { useStyled } from 'hooks';

import { GlassScrollEdge } from '../GlassScrollEdge/GlassScrollEdge';
import { scrollEdgeEffectHidden } from './modifiers';

export const NativeForm: React.FC<{ children: React.ReactNode }> = ({
  children,
}) => {
  const { colors } = useStyled();
  const headerHeight = useHeaderHeight();

  return (
    <View style={styles.fill}>
      <Host style={styles.fill} seedColor={colors.primary}>
        <Form
          modifiers={[
            scrollContentBackground('hidden'),
            background(colors.surfaceSecondary),
            scrollEdgeEffectHidden('top'),
          ]}
        >
          {children}
        </Form>
      </Host>
      <GlassScrollEdge anchor={headerHeight} color={colors.surfaceSecondary} />
    </View>
  );
};

interface NativeFormRowProps {
  title: string;
  value?: string;
  external?: boolean;
  onPress: () => void;
}

export const NativeFormRow: React.FC<NativeFormRowProps> = ({
  title,
  value,
  external = false,
  onPress,
}) => (
  <Button onPress={onPress}>
    <HStack spacing={8}>
      <Label title={title} modifiers={[foregroundStyle('primary')]} />
      <Spacer />
      {value ? (
        <Text modifiers={[foregroundStyle('secondary')]}>{value}</Text>
      ) : null}
      <Image
        systemName={external ? 'arrow.up.right' : 'chevron.right'}
        modifiers={[
          font({ textStyle: 'footnote', weight: 'semibold' }),
          foregroundStyle('gray'),
        ]}
      />
    </HStack>
  </Button>
);

const styles = StyleSheet.create({
  fill: {
    flex: 1,
  },
});
