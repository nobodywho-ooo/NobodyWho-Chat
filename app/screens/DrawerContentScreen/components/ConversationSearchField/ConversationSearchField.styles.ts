import { StyleSheet } from 'react-native';
import { CAPSULE_RADIUS, Spacings } from 'style';

export default StyleSheet.create({
  container: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    paddingLeft: Spacings.lg,
    paddingRight: Spacings.sm,
    borderRadius: Spacings.md,
    gap: Spacings.md,
  },
  glassContainer: {
    borderRadius: CAPSULE_RADIUS,
  },
  glass: {
    ...StyleSheet.absoluteFill,
    borderRadius: CAPSULE_RADIUS,
  },
  input: {
    flex: 1,
    alignSelf: 'stretch',
    fontSize: 16,
    paddingVertical: 0,
    paddingHorizontal: 0,
  },
  closeButton: {
    padding: Spacings.xs,
  },
});
