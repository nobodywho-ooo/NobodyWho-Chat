import { StyleSheet } from 'react-native';
import { Spacings } from 'style';

export const TOP_FADE_HEIGHT = Spacings.xxl;

export default StyleSheet.create({
  titleContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    columnGap: Spacings.md,
    paddingHorizontal: Spacings.lg,
    paddingVertical: Spacings.md,
  },
  title: {
    flex: 1,
  },
  pressed: {
    opacity: 0.6,
  },
  scrollContainer: {
    flexShrink: 1,
  },
  scrollContent: {
    paddingHorizontal: Spacings.lg,
    paddingTop: Spacings.xs,
  },
  topFade: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    height: TOP_FADE_HEIGHT,
  },
  topFadeGradient: {
    flex: 1,
  },
});
