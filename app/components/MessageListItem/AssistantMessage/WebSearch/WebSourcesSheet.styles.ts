import { StyleSheet } from 'react-native';
import { Spacings } from 'style';

const PRESSED_OPACITY = 0.6;

export default StyleSheet.create({
  rowContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacings.md,
    paddingVertical: Spacings.md,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  lastRowContainer: {
    borderBottomWidth: 0,
  },
  pressedContainer: {
    opacity: PRESSED_OPACITY,
  },
  faviconContainer: {
    width: 36,
    height: 36,
    borderRadius: Spacings.sm,
    alignItems: 'center',
    justifyContent: 'center',
  },
  rowTextContainer: {
    flex: 1,
    minWidth: 0,
    gap: Spacings.xxs,
  },
});
