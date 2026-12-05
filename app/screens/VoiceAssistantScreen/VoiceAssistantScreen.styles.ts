import { StyleSheet } from 'react-native';
import { Spacings } from 'style';

export default StyleSheet.create({
  container: {
    flex: 1,
  },
  bodyContainer: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: Spacings.xxl,
    gap: Spacings.xl,
  },
  preferencesContainer: {
    flex: 1,
  },
  preferencesContent: {
    paddingHorizontal: Spacings.xl,
    paddingBottom: Spacings.xxxxl,
  },
  firstPreferencesBlock: {
    paddingTop: Spacings.sm,
  },
  captionsContainer: {
    minHeight: 96,
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacings.sm,
  },
  statusText: {
    textAlign: 'center',
  },
  actionContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingBottom: Spacings.xxl,
  },
  glowContainer: {
    ...StyleSheet.absoluteFill,
  },
  buttonContainer: {
    width: 76,
    height: 76,
    borderRadius: 38,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
