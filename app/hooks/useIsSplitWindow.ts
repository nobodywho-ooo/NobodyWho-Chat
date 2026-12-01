import { I18nManager } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useVerticalBarEdgeIOS } from 'expo-status-bar';
import { isIOS } from 'helpers';

// Whether the app runs in a Split View window on iPhone Duo's open display.
export const useIsSplitWindow = (): boolean => {
  const edge = useVerticalBarEdgeIOS();
  const insets = useSafeAreaInsets();

  if (!isIOS || edge == null) {
    return false;
  }

  const isLeftEdge = (edge === 'leading') !== I18nManager.isRTL;
  const edgeInset = isLeftEdge ? insets.left : insets.right;

  return edgeInset === 0 && insets.top === 0;
};
