import { renderHook } from '@testing-library/react-native';

import {
  mockUseSafeAreaInsets,
  mockUseVerticalBarEdgeIOS,
} from 'jest/mock/node-modules';

import { useIsSplitWindow } from '../useIsSplitWindow';

const setBar = (
  edge: 'leading' | 'trailing' | null,
  insets: { left: number; right: number; top?: number },
) => {
  mockUseVerticalBarEdgeIOS.mockReturnValue(edge as never);
  mockUseSafeAreaInsets.mockReturnValue({ top: 0, bottom: 34, ...insets });
};

afterEach(() => {
  mockUseVerticalBarEdgeIOS.mockReturnValue(null as never);
  mockUseSafeAreaInsets.mockReturnValue({
    top: 0,
    bottom: 0,
    left: 0,
    right: 0,
  });
});

test('a Split View window: the vertical bar runs down its outer edge without the status bar', async () => {
  setBar('leading', { left: 0, right: 0 });
  const { result } = await renderHook(() => useIsSplitWindow());
  expect(result.current).toBe(true);
});

test('folded or full screen: the vertical bar holds the status bar, with an inset on its edge', async () => {
  setBar('trailing', { left: 0, right: 84 });
  const { result } = await renderHook(() => useIsSplitWindow());
  expect(result.current).toBe(false);
});

test('no vertical bar (regular iPhones, open display in portrait) is not split', async () => {
  setBar(null, { left: 0, right: 0 });
  const { result } = await renderHook(() => useIsSplitWindow());
  expect(result.current).toBe(false);
});

test('back at full width with the bar still off, the status bar is at the top: not split, so the bar comes back', async () => {
  setBar('trailing', { left: 0, right: 0, top: 82 });
  const { result } = await renderHook(() => useIsSplitWindow());
  expect(result.current).toBe(false);
});
