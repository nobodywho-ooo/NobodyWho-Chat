import { I18nManager } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useVerticalBarEdgeIOS } from 'expo-status-bar';

import { useSidebar } from './Sidebar';

const VERTICAL_BAR_TITLE_OFFSET = 64;

export const useHeaderTitleInsets = () => {
  const edge = useVerticalBarEdgeIOS();
  const insets = useSafeAreaInsets();
  const { isSidebarShown } = useSidebar();

  if (edge == null) {
    return { left: 0, right: 0 };
  }

  const isLeftEdge = (edge === 'leading') !== I18nManager.isRTL;
  const barInset = isLeftEdge ? insets.left : insets.right;
  const offset = barInset > 0 ? VERTICAL_BAR_TITLE_OFFSET : 0;

  return {
    left: isLeftEdge && !isSidebarShown ? offset : 0,
    right: isLeftEdge ? 0 : offset,
  };
};
