import { StyleProp, StyleSheet, ViewStyle } from 'react-native';
import { isIOS } from 'helpers';
import { NWColors, Spacings } from 'style';
import { Theme } from 'types';

const BORDER_WIDTH = 1;
const BORDER_WIDTH_IOS = 1.5;

const styles = StyleSheet.create({
  container: {
    borderWidth: BORDER_WIDTH,
    borderRadius: 12,
    padding: Spacings.md,
    marginBottom: Spacings.sm,
    gap: Spacings.sm,
  },
  containerIOS: {
    borderWidth: BORDER_WIDTH_IOS,
    borderColor: 'transparent',
    borderRadius: 16,
    padding: Spacings.md - (BORDER_WIDTH_IOS - BORDER_WIDTH),
    marginBottom: Spacings.md,
  },
  raisedLightIOS: {
    boxShadow: '0px 4px 16px rgba(0, 0, 0, 0.08)',
  },
  raisedDarkIOS: {
    boxShadow: '0px 4px 16px rgba(0, 0, 0, 0.6)',
  },
  headerContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacings.md,
  },
  logoContainer: {
    alignSelf: 'stretch',
    justifyContent: 'center',
    paddingHorizontal: Spacings.sm,
  },
  headingContainer: {
    flex: 1,
    gap: Spacings.xs,
  },
  nameContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacings.sm,
  },
  modelContainer: {
    flexShrink: 1,
  },
  pipelineContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacings.xs,
  },
  tagsContainer: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: Spacings.xs,
  },
  pipelineLabel: {
    flex: 1,
  },
});

export default styles;

interface ContainerStyleOptions {
  isSelected?: boolean;
  theme: Theme;
  colors: NWColors;
}

const iosContainerStyle = ({
  isSelected,
  theme,
  colors,
}: ContainerStyleOptions): StyleProp<ViewStyle> => [
  styles.container,
  styles.containerIOS,
  { backgroundColor: colors.surfaceRaised },
  theme === 'light' ? styles.raisedLightIOS : styles.raisedDarkIOS,
  isSelected && { borderColor: colors.onSurface },
];

const defaultContainerStyle = ({
  isSelected,
  colors,
}: ContainerStyleOptions): StyleProp<ViewStyle> => [
  styles.container,
  { borderColor: isSelected ? colors.onSurfaceVariant : colors.border },
];

export const getContainerStyle = isIOS
  ? iosContainerStyle
  : defaultContainerStyle;
