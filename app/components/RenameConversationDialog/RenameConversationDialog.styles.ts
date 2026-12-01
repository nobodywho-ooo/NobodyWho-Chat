import { StyleSheet } from 'react-native';
import { Spacings } from 'style';

/** Distance of the dialog from the top of the window, as a share of its height. */
export const TOP_OFFSET_RATIO = 0.2;

export default StyleSheet.create({
  backdrop: {
    flex: 1,
    alignItems: 'center',
    paddingHorizontal: Spacings.xxl,
    backgroundColor: 'rgba(0, 0, 0, 0.4)',
  },
  backdropPressable: {
    ...StyleSheet.absoluteFill,
  },
  dialog: {
    width: '100%',
    maxWidth: 400,
    borderRadius: 28,
    paddingTop: Spacings.xl,
    paddingHorizontal: Spacings.xl,
    paddingBottom: Spacings.md,
  },
  title: {
    marginBottom: Spacings.lg,
  },
  input: {
    fontSize: 16,
    paddingVertical: Spacings.sm,
    paddingHorizontal: 0,
    borderBottomWidth: 2,
  },
  buttons: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    gap: Spacings.sm,
    marginTop: Spacings.lg,
  },
  button: {
    paddingVertical: Spacings.sm,
    paddingHorizontal: Spacings.md,
  },
});
