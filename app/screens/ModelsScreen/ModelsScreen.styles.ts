import { StyleSheet } from 'react-native';
import { Layout } from 'style';

const HEADER_BUTTON_SIZE = 44;

export default StyleSheet.create({
  container: Layout.container,
  headerRight: {
    width: HEADER_BUTTON_SIZE,
    height: HEADER_BUTTON_SIZE,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
