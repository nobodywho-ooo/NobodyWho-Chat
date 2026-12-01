import { StyleSheet } from 'react-native';
import { Spacings } from 'style';

export default StyleSheet.create({
  scrollContent: {
    rowGap: Spacings.xs,
  },
  sectionLabel: {
    marginTop: Spacings.md,
    textTransform: 'uppercase',
    letterSpacing: 0.5,
  },
  code: {
    fontFamily: 'Courier',
    fontSize: 13,
    lineHeight: 18,
  },
});
