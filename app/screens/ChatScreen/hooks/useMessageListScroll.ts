import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Platform, View } from 'react-native';
import {
  type AnchoredEndSpaceConfig,
  type LegendListRef,
} from '@legendapp/list/react-native';
import {
  useKeyboardChatComposerInset,
  useKeyboardScrollToEnd,
} from '@legendapp/list/keyboard';
import {
  KeyboardController,
  KeyboardEvents,
} from 'react-native-keyboard-controller';
import { streamedMessageStore } from 'hooks';
import { Spacings } from 'style';
import { DisplayMessage } from 'types';

import { UserMessage } from '../../../components/MessageListItem/UserMessage/UserMessage';
import { isDemoMode, markDemoShown } from '../../../services/demo/demoState';

const ANCHOR_OFFSET = Spacings.md; // Breathing room between the header and the message parked at the top of the list

const ANCHOR_MAX_LINES = 2;

const ANCHOR_MAX_SIZE =
  ANCHOR_MAX_LINES * UserMessage.LINE_HEIGHT +
  2 * UserMessage.BUBBLE_PADDING_VERTICAL +
  2 * UserMessage.ROW_MARGIN_VERTICAL;

const BOTTOM_OFFSET = 10_000_000; // Further than any conversation is tall; the list clamps it to however far it can actually go

const EDGE_EPSILON = 1; // Sub-pixel rounding between measured rows and the scroll offset

type ListState = ReturnType<LegendListRef['getState']>;

// Whether the bottom of the newest message is visible above whatever covers the end of the list (composer, keyboard).
// This is a different question from the list's own isAtEnd, which also counts the blank space reserved under a parked message:
// - with a sent message longer than the anchor cap, that space reaches past the screen, so the list reads "not at end" while the whole conversation is on screen.
// - on Android the end inset it uses comes back from the native scroll view a few frames late, so every time the space shrinks under a new line of the answer
//   the list reads "not at end" for those frames, and the chevron flashes.
// Undefined while the newest message has not been measured yet: there is nothing to judge until it has.
const isLastRowInView = (
  state: ListState,
  topInset: number,
  coveredEnd: number,
): boolean | undefined => {
  const lastIndex = state.data.length - 1;

  if (lastIndex < 0) {
    return false;
  }

  const top = state.positionAtIndex(lastIndex);
  const size = state.sizeAtIndex(lastIndex);

  if (top === undefined || size === undefined) {
    return undefined;
  }

  const visibleEnd = state.scroll + state.scrollLength - coveredEnd;

  return topInset + top + size <= visibleEnd + EDGE_EPSILON;
};

// topInset: how much of the list sits under a transparent header, so the parked message lands below it rather than behind it.
// keyboardOffset: how much of the keyboard's height the composer does not rise by (the bottom safe area it already sits above).
export const useMessageListScroll = (
  messages: DisplayMessage[],
  topInset = 0,
  keyboardOffset = 0,
) => {
  const anchorOffset = ANCHOR_OFFSET + topInset;

  const listRef = useRef<LegendListRef>(null);
  const composerRef = useRef<React.ComponentRef<typeof View>>(null);

  const [anchorIndex, setAnchorIndex] = useState<number | undefined>(undefined); // Index of the sent message parked at the top of the list
  const [following, setFollowing] = useState(false);
  const [atEnd, setAtEnd] = useState(true); // Whether the end of the conversation is in view, which is what decides if the scroll-to-bottom chevron is offered.

  const { contentInsetEndAdjustment, onComposerLayout } =
    useKeyboardChatComposerInset(listRef, composerRef);
  const { freeze } = useKeyboardScrollToEnd({ listRef });

  const refreshAtEndRef = useRef(() => {});
  const anchoringRef = useRef(false);

  useEffect(() => {
    const list = listRef.current;

    if (anchorIndex === undefined || list === null) {
      anchoringRef.current = false;
      return;
    }

    freeze.set(true);
    const release = () => {
      freeze.set(false);
      anchoringRef.current = false;
      refreshAtEndRef.current();
    };
    list
      .scrollToIndex({
        index: anchorIndex,
        viewPosition: 0,
        viewOffset: anchorOffset,
        animated: anchorIndex > 0,
      })
      .then(release, release);
  }, [anchorIndex, anchorOffset, freeze]);

  // Only the list's signal is trusted for "at end": a reading taken before it has laid out says "not at end".
  // When it says "not at end", the chevron is still held back while the newest message is fully in view.
  const listAtEndRef = useRef(true);

  const keyboardMovingRef = useRef(false);

  const refreshAtEnd = useCallback(() => {
    const list = listRef.current;

    if (listAtEndRef.current || list === null) {
      setAtEnd(true);

      return;
    }

    if (
      Platform.OS === 'android' &&
      (keyboardMovingRef.current || anchoringRef.current)
    ) {
      return;
    }

    const keyboardLift = Math.max(
      0,
      KeyboardController.state().height - keyboardOffset,
    );

    const coveredEnd = contentInsetEndAdjustment.value + keyboardLift;
    const inView = isLastRowInView(list.getState(), topInset, coveredEnd);

    if (inView !== undefined) {
      setAtEnd(inView);
    }
  }, [contentInsetEndAdjustment, keyboardOffset, topInset]);
  refreshAtEndRef.current = refreshAtEnd;

  useEffect(() => {
    if (Platform.OS !== 'android') {
      return;
    }

    // Fix ScrollToBottomButton blinking on Android at bottom of long conversation
    const moving = (value: boolean) => () => {
      keyboardMovingRef.current = value;

      if (!value) {
        refreshAtEnd();
      }
    };

    const subscriptions = [
      KeyboardEvents.addListener('keyboardWillShow', moving(true)),
      KeyboardEvents.addListener('keyboardWillHide', moving(true)),
      KeyboardEvents.addListener('keyboardDidShow', moving(false)),
      KeyboardEvents.addListener('keyboardDidHide', moving(false)),
    ];

    return () => subscriptions.forEach(subscription => subscription.remove());
  }, [refreshAtEnd]);

  useEffect(() => {
    const state = listRef.current?.getState();

    if (!state) {
      return;
    }

    const unsubscribes = [
      state.listen('isAtEnd', isAtEnd => {
        listAtEndRef.current = isAtEnd;
        refreshAtEnd();
      }),
      state.listen('totalSize', refreshAtEnd),
    ];

    return () => unsubscribes.forEach(unsubscribe => unsubscribe());
  }, [refreshAtEnd]);

  // Scrolling away from the end only flips the list's signal once; the newest message leaving the screen is seen here.
  const onScroll = useCallback(() => {
    if (!listAtEndRef.current) {
      refreshAtEnd();
    }
  }, [refreshAtEnd]);

  const scrollingToBottomRef = useRef(false);
  const missedScrollToBottomRef = useRef(false);
  const replayFrameRef = useRef<number | undefined>(undefined);

  const scrollToBottomNow = useCallback(function runScrollToBottom(
    animated: boolean,
  ) {
    if (scrollingToBottomRef.current) {
      missedScrollToBottomRef.current = true;
      return;
    }

    scrollingToBottomRef.current = true;

    try {
      listRef.current?.scrollToOffset({ offset: BOTTOM_OFFSET, animated });
    } finally {
      scrollingToBottomRef.current = false;
    }

    if (missedScrollToBottomRef.current) {
      missedScrollToBottomRef.current = false;
      replayFrameRef.current = requestAnimationFrame(() => {
        replayFrameRef.current = undefined;
        runScrollToBottom(animated);
      });
    }
  }, []);

  useEffect(
    () => () => {
      if (replayFrameRef.current !== undefined) {
        cancelAnimationFrame(replayFrameRef.current);
        replayFrameRef.current = undefined;
      }
    },
    [],
  );

  const streamedContent = messages[messages.length - 1]?.content;
  useEffect(() => {
    if (!following) {
      return;
    }
    scrollToBottomNow(false);
  }, [following, streamedContent, scrollToBottomNow]);

  // An answer being written reaches `messages` only once it is finished (see
  // streamedMessageStore); until then its flushes are followed from the store.
  const lastUid = messages[messages.length - 1]?.uid;
  useEffect(() => {
    if (!following || lastUid === undefined) {
      return;
    }
    return streamedMessageStore.subscribe(lastUid, () =>
      scrollToBottomNow(false),
    );
  }, [following, lastUid, scrollToBottomNow]);

  useEffect(() => {
    if (!following) {
      return;
    }
    return listRef.current
      ?.getState()
      .listen('totalSize', () => scrollToBottomNow(false));
  }, [following, scrollToBottomNow]);

  const anchorSentMessage = useCallback(
    (index: number) => {
      anchoringRef.current = index !== anchorIndex;
      setFollowing(false);
      setAnchorIndex(index);
    },
    [anchorIndex],
  );

  const scrollToBottom = useCallback(() => {
    setAnchorIndex(undefined);
    setFollowing(true);
    scrollToBottomNow(true);
  }, [scrollToBottomNow]);

  const onScrollBeginDrag = useCallback(() => setFollowing(false), []);

  const showConversation = useCallback(() => {
    setAnchorIndex(undefined);
    setFollowing(false);
    listAtEndRef.current = true;
    setAtEnd(true);
    listRef.current?.clearCaches({ mode: 'sizes' });

    // Demo mode
    if (isDemoMode()) {
      listRef.current?.scrollToOffset({ offset: 0, animated: false });
      markDemoShown('conversation');
      return;
    }

    listRef.current?.scrollToEnd({ animated: false });
  }, []);

  const anchorHasAttachment =
    anchorIndex !== undefined &&
    (messages[anchorIndex]?.documentsPath?.length ?? 0) > 0;

  const anchoredEndSpace: AnchoredEndSpaceConfig | undefined =
    anchorIndex === undefined
      ? undefined
      : {
          anchorIndex,
          anchorMaxSize: anchorHasAttachment ? undefined : ANCHOR_MAX_SIZE,
          anchorOffset,
        };

  return {
    listRef,
    composerRef,
    onComposerLayout,
    contentInsetEndAdjustment,
    freeze,
    anchoredEndSpace,
    maintainVisibleContentPosition: anchorIndex !== undefined,
    onScrollBeginDrag,
    onScroll,
    canScrollToBottom: !atEnd && !following,
    anchorSentMessage,
    scrollToBottom,
    showConversation,
  };
};

export type MessageListScroll = ReturnType<typeof useMessageListScroll>;
