import { StyleSheet } from 'react-native';
import { CAPSULE_RADIUS, Spacings } from 'style';

const RADIUS = Spacings.md;

export default StyleSheet.create({
  actionButton: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'flex-start',
    paddingVertical: Spacings.md,
    paddingHorizontal: Spacings.lg,
    borderRadius: RADIUS,
    gap: Spacings.md,
  },
  glassButton: {
    borderRadius: CAPSULE_RADIUS,
  },
  glass: {
    ...StyleSheet.absoluteFill,
    borderRadius: CAPSULE_RADIUS,
  },
  pressed: {
    opacity: 0.6,
  },
  actionLabel: {
    fontWeight: '500',
  },
});
