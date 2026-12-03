import { StyleSheet } from 'react-native';
import { Spacings } from 'style';

export default StyleSheet.create({
  container: {
    flex: 1,
  },
  headerContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: Spacings.xl,
    paddingTop: Spacings.sm,
    paddingBottom: Spacings.md,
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
    gap: Spacings.xxl,
    paddingBottom: Spacings.xxl,
  },
  bloomContainer: {
    ...StyleSheet.absoluteFill,
    transformOrigin: 'top',
  },
  buttonContainer: {
    width: 76,
    height: 76,
    borderRadius: 38,
    alignItems: 'center',
    justifyContent: 'center',
  },
  headerTitle: {
    flex: 1,
    textAlign: 'center',
    paddingHorizontal: Spacings.sm,
  },
});
