import { StyleSheet } from 'react-native';
import { Spacings } from 'style';

export const PIN_ICON_SIZE = 14;

export default StyleSheet.create({
  container: {
    marginHorizontal: Spacings.sm,
    borderRadius: Spacings.sm,
  },
  item: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacings.sm,
    paddingVertical: Spacings.md,
    paddingHorizontal: Spacings.md,
    borderRadius: Spacings.sm,
  },
  itemText: {
    flex: 1,
    fontSize: 15,
  },
});
