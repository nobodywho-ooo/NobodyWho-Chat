import { Platform } from 'react-native';
import { renderHook, act } from '@testing-library/react-native';
import type { LegendListRef } from '@legendapp/list/react-native';

import type { DisplayMessage } from 'types';

import {
  mockEmitKeyboardEvent,
  mockKeyboardListeners,
  mockListState,
  mockScrollToOffset,
} from '../../../../jest/mock/node-modules';
import { useMessageListScroll } from '../hooks/useMessageListScroll';

const messages = [
  { role: 'user', content: 'Explain a complex topic simply' },
  { role: 'assistant', content: 'Imagine quantum computing' },
] as DisplayMessage[];

const listStub = {
  clearCaches: jest.fn(),
  getState: () => mockListState,
  scrollToIndex: jest.fn(() => Promise.resolve()),
  scrollToOffset: mockScrollToOffset,
} as unknown as LegendListRef;

// A scroll makes legend-list size the items it has never measured, and it
// reports each of those sizes through `totalSize` synchronously, from inside
// the scroll call itself. That is the loop the hook has to survive: following
// the answer means scrolling on `totalSize`, and the scroll reports
// `totalSize` right back.
const scrollReportingSizes = (reports: number) => {
  let remaining = reports;
  mockScrollToOffset.mockImplementation(() => {
    if (remaining > 0) {
      remaining--;
      mockListState.emitTotalSize(1000 + remaining);
    }
  });
};

// Following the answer is what subscribes the hook to `totalSize`.
const renderFollowingList = async () => {
  const view = await renderHook(() => useMessageListScroll(messages));
  view.result.current.listRef.current = listStub;
  await act(() => view.result.current.scrollToBottom());
  mockScrollToOffset.mockClear();
  return view;
};

beforeEach(() => {
  mockListState.reset();
  mockScrollToOffset.mockReset();
  mockKeyboardListeners.clear();
});

it('does not recurse when its own scroll keeps reporting sizes', async () => {
  const view = await renderFollowingList();
  scrollReportingSizes(Number.POSITIVE_INFINITY);

  await expect(
    act(() => mockListState.emitTotalSize(1200)),
  ).resolves.not.toThrow();
  expect(mockScrollToOffset).toHaveBeenCalledTimes(1);
  expect(view.result.current.canScrollToBottom).toBe(false);
});

// The replay is a frame away, so it can still be waiting when the screen closes
// — and a scroll that keeps reporting sizes re-arms it every frame, so what is
// left running is an unbounded loop against a list that no longer exists. (In
// this suite it also used to land inside whatever test ran next, scrolling the
// shared stub an extra time.)
it('drops a pending replay when the screen goes away', async () => {
  const view = await renderFollowingList();
  scrollReportingSizes(Number.POSITIVE_INFINITY);

  await act(() => mockListState.emitTotalSize(1200));
  expect(mockScrollToOffset).toHaveBeenCalledTimes(1); // the replay is now armed

  await view.unmount();
  mockScrollToOffset.mockClear();

  await act(async () => {
    await new Promise(resolve => requestAnimationFrame(resolve));
  });

  expect(mockScrollToOffset).not.toHaveBeenCalled();
});

it('replays the scroll it had to skip', async () => {
  await renderFollowingList();
  scrollReportingSizes(1);

  await act(async () => {
    mockListState.emitTotalSize(1200);
    await new Promise(resolve => requestAnimationFrame(resolve));
  });

  expect(mockScrollToOffset).toHaveBeenCalledTimes(2);
});

// --- Scroll-to-bottom chevron ------------------------------------------------

// The newest message ends `hidden` points below the visible end of the list,
// and the list itself reports "not at end".
const renderWithLastRowHidden = async (hidden: number) => {
  mockListState.data = messages;
  mockListState.scroll = 0;
  mockListState.scrollLength = 800;
  mockListState.rows = [
    { top: 0, size: 100 },
    { top: 100, size: 700 + hidden },
  ];
  // The hook subscribes to the list when its inputs change, so attach the
  // list first and then change the header inset to make it subscribe.
  const view = await renderHook(
    ({ topInset }: { topInset: number }) =>
      useMessageListScroll(messages, topInset),
    { initialProps: { topInset: 1 } },
  );
  view.result.current.listRef.current = listStub;
  await view.rerender({ topInset: 0 });
  await act(() => mockListState.emitIsAtEnd(false));
  return view;
};

it('offers the chevron as soon as the newest message is covered', async () => {
  const view = await renderWithLastRowHidden(10);

  expect(view.result.current.canScrollToBottom).toBe(true);
});

it('does not judge a newest message that has not been measured yet', async () => {
  mockListState.data = messages;
  mockListState.scrollLength = 800;
  mockListState.rows = [{ top: 0, size: 100 }];
  const view = await renderHook(
    ({ topInset }: { topInset: number }) =>
      useMessageListScroll(messages, topInset),
    { initialProps: { topInset: 1 } },
  );
  view.result.current.listRef.current = listStub;
  await view.rerender({ topInset: 0 });

  await act(() => mockListState.emitIsAtEnd(false));

  expect(view.result.current.canScrollToBottom).toBe(false);
});

// The list rises with the keyboard a frame at a time, from a scroll range that
// already holds the keyboard's whole height: mid-way, the newest message reads
// as covered.
it('on Android, judges the chevron once the keyboard has stopped moving', async () => {
  jest.replaceProperty(Platform, 'OS', 'android');
  const view = await renderWithLastRowHidden(-100);

  await act(() => mockEmitKeyboardEvent('keyboardWillShow'));
  mockListState.rows[1].size += 160;
  await act(() => mockListState.emitTotalSize(1000));
  expect(view.result.current.canScrollToBottom).toBe(false);

  await act(() => mockEmitKeyboardEvent('keyboardDidShow'));
  expect(view.result.current.canScrollToBottom).toBe(true);
});

it('on Android, judges the chevron once the sent message has been carried to the top', async () => {
  jest.replaceProperty(Platform, 'OS', 'android');
  let arrive = () => {};
  (listStub.scrollToIndex as jest.Mock).mockImplementationOnce(
    () => new Promise<void>(resolve => (arrive = resolve)),
  );
  const view = await renderWithLastRowHidden(-100);

  await act(() => view.result.current.anchorSentMessage(1));
  mockListState.rows[1].size += 160;
  await act(() => mockListState.emitTotalSize(1000));
  expect(view.result.current.canScrollToBottom).toBe(false);

  await act(async () => arrive());
  expect(view.result.current.canScrollToBottom).toBe(true);
});
