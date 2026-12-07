import { StyleSheet } from 'react-native';
import { isLiquidGlassSupported } from '@callstack/liquid-glass';
import { iconButtonSize } from 'components';
import { Spacings } from 'style';

const TOP_GRADIENT_HEIGHT = 10;
export const BOTTOM_FADE_HEIGHT = 64;
const CARD_RADIUS = 16;
const MARGIN_RIGHT_ICON_BUTTON = Spacings.sm;

export const BAR_BUTTON_SIZE = iconButtonSize(true);

const BAR_PADDING = Spacings.sm;
const OPAQUE_BORDER_WIDTH = 1;
const BAR_ROW_GAP = Spacings.sm;
export const BAR_RADIUS =
  BAR_PADDING +
  BAR_BUTTON_SIZE / 2 +
  (isLiquidGlassSupported ? 0 : OPAQUE_BORDER_WIDTH);

export const styles = StyleSheet.create({
  mainContainer: {
    left: 0,
    right: 0,
  },
  inputFieldContainer: {
    paddingTop: Spacings.xs,
    paddingHorizontal: Spacings.md,
  },
  topGradient: {
    position: 'absolute',
    left: 0,
    right: 0,
    top: -TOP_GRADIENT_HEIGHT,
    height: TOP_GRADIENT_HEIGHT,
  },
  bottomFade: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    height: BOTTOM_FADE_HEIGHT,
  },
  opaqueCard: {
    borderWidth: OPAQUE_BORDER_WIDTH,
  },
  glassCard: {
    borderRadius: CARD_RADIUS,
    borderCurve: 'continuous',
  },
  bar: {
    borderRadius: BAR_RADIUS,
    borderCurve: 'continuous',
    padding: BAR_PADDING,
  },
  barExpanded: {
    paddingBottom: BAR_PADDING + BAR_BUTTON_SIZE + BAR_ROW_GAP,
  },
  textInputContainer: {
    minHeight: BAR_BUTTON_SIZE,
    justifyContent: 'center',
  },
  textInputContainerCompact: {
    marginLeft: BAR_BUTTON_SIZE + Spacings.sm,
    marginRight: 2 * (BAR_BUTTON_SIZE + Spacings.sm),
  },
  textInput: {
    paddingVertical: Spacings.sm,
    paddingHorizontal: Spacings.sm,
    fontSize: 16,
    maxHeight: 100,
  },
  textInputCompact: {
    paddingHorizontal: 0,
  },
  buttonRow: {
    position: 'absolute',
    left: BAR_PADDING,
    right: BAR_PADDING,
    bottom: BAR_PADDING,
    height: BAR_BUTTON_SIZE,
    flexDirection: 'row',
    alignItems: 'center',
  },
  buttonRowSpacer: {
    flex: 1,
  },
  iconButtonSpacing: {
    marginRight: MARGIN_RIGHT_ICON_BUTTON,
  },
  transcriptionLoaderContainer: {
    width: BAR_BUTTON_SIZE,
    height: BAR_BUTTON_SIZE,
    marginRight: MARGIN_RIGHT_ICON_BUTTON,
    alignItems: 'center',
    justifyContent: 'center',
  },
  attachOptionsList: {
    alignSelf: 'flex-start',
    borderRadius: CARD_RADIUS,
    paddingHorizontal: Spacings.lg,
    paddingVertical: Spacings.md,
    rowGap: Spacings.md,
    marginBottom: Spacings.sm,
    marginHorizontal: Spacings.md,
  },
  attachOption: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  attachLabel: {
    marginLeft: Spacings.xs,
  },
});
