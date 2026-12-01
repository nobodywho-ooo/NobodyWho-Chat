import { StyleSheet } from 'react-native';
import { Spacings } from 'style';

export const TOP_FADE_HEIGHT = Spacings.xxl;

export default StyleSheet.create({
  titleContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    columnGap: Spacings.sm,
    paddingHorizontal: Spacings.lg,
    paddingVertical: Spacings.md,
  },
  title: {
    flexShrink: 1,
  },
  scrollContainer: {
    flex: 1,
  },
  scrollContent: {
    paddingHorizontal: Spacings.lg,
  },
  content: {
    alignItems: 'flex-start',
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
