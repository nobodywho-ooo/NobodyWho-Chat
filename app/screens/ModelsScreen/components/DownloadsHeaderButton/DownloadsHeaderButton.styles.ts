import { StyleSheet } from 'react-native';
import { Spacings } from 'style';

const BUTTON_SIZE = 36;
export const RING_SIZE = 30;
export const RING_STROKE = 2.5;
export const RING_RADIUS = (RING_SIZE - RING_STROKE) / 2;
export const RING_CIRCUMFERENCE = 2 * Math.PI * RING_RADIUS;
const RING_INSET = (BUTTON_SIZE - RING_SIZE) / 2;
const BADGE_SIZE = 16;
const BADGE_BORDER = 1.5;
const BADGE_FONT_SIZE = 10;

export default StyleSheet.create({
  button: {
    width: BUTTON_SIZE,
    height: BUTTON_SIZE,
    alignItems: 'center',
    justifyContent: 'center',
  },
  pressed: {
    opacity: 0.6,
  },
  ring: {
    position: 'absolute',
    top: RING_INSET,
    left: RING_INSET,
  },
  badge: {
    position: 'absolute',
    top: 0,
    right: 0,
    minWidth: BADGE_SIZE,
    height: BADGE_SIZE,
    paddingHorizontal: Spacings.xxs,
    borderRadius: BADGE_SIZE / 2,
    borderWidth: BADGE_BORDER,
    alignItems: 'center',
    justifyContent: 'center',
  },
  badgeText: {
    fontSize: BADGE_FONT_SIZE,
    lineHeight: BADGE_FONT_SIZE + 2,
    fontVariant: ['tabular-nums'],
  },
});
