import { StyleSheet } from 'react-native';
import { CAPSULE_RADIUS } from 'style';

export const GLASS_TINT = 'rgba(6, 10, 16, 0.55)';
export const LABEL_COLOR = '#FFFFFF';

const RIM_WIDTH = 1.5;

export default StyleSheet.create({
  container: {
    borderRadius: CAPSULE_RADIUS,
  },
  glass: {
    borderRadius: CAPSULE_RADIUS,
  },
  fill: {
    position: 'absolute',
    top: RIM_WIDTH,
    left: RIM_WIDTH,
    right: RIM_WIDTH,
    bottom: RIM_WIDTH,
    borderRadius: CAPSULE_RADIUS,
    experimental_backgroundImage:
      'linear-gradient(180deg, rgba(2, 8, 16, 0.94) 0%, rgba(22, 28, 36, 0.88) 50%, rgba(112, 118, 126, 0.82) 100%)',
  },
  content: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingVertical: 12,
    paddingHorizontal: 24,
  },
  label: {
    color: LABEL_COLOR,
    fontSize: 16,
    fontWeight: '600',
  },
});
