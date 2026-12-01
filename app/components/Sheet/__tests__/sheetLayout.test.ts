import {
  FLOATING_MARGIN,
  FLOATING_MAX_WIDTH,
  STANDARD_MAX_WIDTH,
  sheetLayout,
} from '../sheetLayout';

// iPhone Duo: folded 466 x 678 and open 951 x 669 pt, with its vertical bar on
// the right (84-pt inset).
const FOLDED = { windowWidth: 466, windowHeight: 678 };
const OPEN = { windowWidth: 951, windowHeight: 669 };
const base = {
  insetLeft: 0,
  insetRight: 84,
  isHalfFolded: false,
  isSplitWindow: false,
};
const floating = { margin: FLOATING_MARGIN, cardMaxWidth: FLOATING_MAX_WIDTH };
const standard = { margin: 0, cardMaxWidth: STANDARD_MAX_WIDTH };

// The card's span across the window, as the sheet library places it.
const cardSpan = (
  windowWidth: number,
  { left, right, maxWidth, placement }: ReturnType<typeof sheetLayout>,
) => {
  const column = Math.min(maxWidth, windowWidth);
  const columnLeft = placement === 'start' ? 0 : (windowWidth - column) / 2;
  return { from: columnLeft + left, to: columnLeft + column - right };
};

describe.each([
  ['floating', floating],
  ['standard', standard],
])('%s sheet', (_name, variant) => {
  test('open: centred on the screen, clear of the vertical bar', () => {
    const { from, to } = cardSpan(
      OPEN.windowWidth,
      sheetLayout({ ...variant, ...base, ...OPEN }),
    );

    expect((from + to) / 2).toBe(OPEN.windowWidth / 2);
    expect(to).toBeLessThanOrEqual(OPEN.windowWidth - 84);
  });

  test('folded: no room to centre, so the sheet keeps clear of the vertical bar', () => {
    const { from, to } = cardSpan(
      FOLDED.windowWidth,
      sheetLayout({ ...variant, ...base, ...FOLDED }),
    );

    expect(from).toBe(variant.margin);
    expect(to).toBe(FOLDED.windowWidth - 84 - variant.margin);
  });

  test('half folded: on the left page, clear of the fold', () => {
    const layout = sheetLayout({
      ...variant,
      ...base,
      ...OPEN,
      isHalfFolded: true,
    });
    const { from, to } = cardSpan(OPEN.windowWidth, layout);

    expect(layout.placement).toBe('start');
    expect(from).toBe(variant.margin);
    expect(to).toBeLessThan(OPEN.windowWidth / 2);
  });

  test('half folded in a Split View window: centred as usual', () => {
    const layout = sheetLayout({
      ...variant,
      ...base,
      insetRight: 0,
      windowWidth: 469,
      windowHeight: 669,
      isHalfFolded: true,
      isSplitWindow: true,
    });

    expect(layout.placement).toBe('center');
  });
});
