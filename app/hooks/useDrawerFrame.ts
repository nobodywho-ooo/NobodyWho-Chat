import { useWindowDimensions } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  DRAWER_MAX_WIDTH,
  PHONE_MAX_WIDTH,
  SIDEBAR_WIDTH,
  WIDE_LAYOUT_MIN_WIDTH,
} from 'style';

const overlayWidth = (windowWidth: number) =>
  windowWidth <= PHONE_MAX_WIDTH ? windowWidth : DRAWER_MAX_WIDTH;

// Drawer geometry, read from the live window so it follows a foldable opening
// or closing, iPad multitasking and rotation mid-session.
//
// The menu: an overlay covering the whole window on phones, capped on larger
// windows, and a permanent sidebar on wide ones (`isSidebar`).
//
// paddingLeft/paddingRight are the safe-area insets of the screen edges the
// drawer touches — on iPhone Duo the status bar is an 84-pt vertical rail on
// the left or right edge in landscape. Apply them to the drawer, or to its
// content when something must still bleed to the edge.
export const useDrawerFrame = () => {
  const { width: windowWidth } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const isSidebar = windowWidth >= WIDE_LAYOUT_MIN_WIDTH;
  const width = isSidebar ? SIDEBAR_WIDTH : overlayWidth(windowWidth);
  const fullWidth = width >= windowWidth;

  return {
    width,
    isSidebar,
    paddingTop: insets.top,
    paddingLeft: insets.left,
    paddingRight: fullWidth ? insets.right : 0,
    // Swipes start anywhere on the screen, not just near the edge.
    swipeEdgeWidth: windowWidth,
  };
};
