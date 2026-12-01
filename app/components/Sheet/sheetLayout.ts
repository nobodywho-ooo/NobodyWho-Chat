import { Spacings } from 'style';

// A floating sheet's gap to the screen's sides, and on iOS to its bottom edge.
export const FLOATING_MARGIN = Spacings.lg;
export const FLOATING_MAX_WIDTH = 480;
export const STANDARD_MAX_WIDTH = 640;

// Room kept between a sheet on the left page and the fold.
const FOLD_CLEARANCE = Spacings.sm;

interface SheetLayoutInput {
  margin: number;
  cardMaxWidth: number;
  windowWidth: number;
  windowHeight: number;
  insetLeft: number;
  insetRight: number;
  isHalfFolded: boolean;
  isSplitWindow: boolean;
}

export interface SheetLayout {
  left: number;
  right: number;
  maxWidth: number;
  placement: 'start' | 'center';
}

// Where a sheet sits across the window
export const sheetLayout = ({
  margin,
  cardMaxWidth,
  windowWidth,
  windowHeight,
  insetLeft,
  insetRight,
  isHalfFolded,
  isSplitWindow,
}: SheetLayoutInput): SheetLayout => {
  const safeLeft = insetLeft + margin;
  const safeRight = insetRight + margin;

  if (isHalfFolded && !isSplitWindow && windowWidth > windowHeight) {
    const pageWidth = windowWidth / 2 - FOLD_CLEARANCE;
    return {
      left: safeLeft,
      right: margin,
      maxWidth: Math.min(cardMaxWidth + safeLeft + margin, pageWidth),
      placement: 'start',
    };
  }

  const centredGap = (windowWidth - cardMaxWidth) / 2;
  const fitsCentred = centredGap >= Math.max(safeLeft, safeRight);
  const left = fitsCentred ? margin : safeLeft;
  const right = fitsCentred ? margin : safeRight;

  return {
    left,
    right,
    maxWidth: cardMaxWidth + left + right,
    placement: 'center',
  };
};
