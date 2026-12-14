import React from 'react';
import {
  act,
  fireEvent,
  render,
  screen,
  within,
} from '@testing-library/react-native';
import type { BottomTabBarProps } from 'expo-router/tabs';
import { mockSetAppState } from 'jest/mock/database';
import { mockUseConversations } from 'jest/mock/hooks';
import { buildConversation } from 'jest/factories/conversation';

import { ChatTabBar } from '../ChatTabBar';

// A gesture's callbacks, as the native handler calls them.
type GestureEvent = Record<string, number | boolean>;
type Callbacks = Partial<
  Record<
    'onBegin' | 'onActivate' | 'onUpdate' | 'onDeactivate' | 'onFinalize',
    (event: GestureEvent) => void
  >
>;

// The shared stub drops the gesture: keep it, so a test can drive it. The bar
// composes three, in this order: the slide, the short hold, the long one.
let mockGestures: Callbacks[] = [];

jest.mock('react-native-gesture-handler', () => {
  const mockReact = require('react');
  return {
    usePanGesture: (config: unknown) => config,
    useLongPressGesture: (config: unknown) => config,
    useSimultaneousGestures: (...gestures: unknown[]) => gestures,
    GestureDetector: ({
      gesture,
      children,
    }: {
      gesture: Callbacks[];
      children: React.ReactNode;
    }) => {
      mockGestures = gesture;
      return mockReact.createElement(mockReact.Fragment, null, children);
    },
  };
});

// Window position of the tab row: the menu is laid out from it.
const ROW_X = 100;
const ROW_Y = 700;

const TAB_WIDTH = 64;
const CHAT_X = TAB_WIDTH / 2;
const VOICE_X = TAB_WIDTH * 1.5;
const CHAT = { key: 'index-key', name: 'index' };
const VOICE = { key: 'voice-key', name: 'voice' };

const renderBar = async (index = 0) => {
  const emit = jest.fn(() => ({ defaultPrevented: false }));
  const navigateToTab = jest.fn();
  const props = {
    state: { index, routes: [CHAT, VOICE] },
    emitter: { emit },
    navigateToTab,
    insets: { top: 0, bottom: 34, left: 0, right: 0 },
  } as unknown as BottomTabBarProps;

  await render(<ChatTabBar {...props} />);

  return { emit, navigateToTab };
};

const at = (x: number, extra: GestureEvent = {}): GestureEvent => ({
  x,
  y: 10,
  absoluteX: ROW_X + x,
  absoluteY: ROW_Y + 10,
  ...extra,
});

const SLIDE = 0;
const HOLD = 1;
const MENU = 2;

const run = (gesture: number, callback: keyof Callbacks, event: GestureEvent) =>
  mockGestures[gesture][callback]?.(event);

// Finger down: every gesture begins.
const touch = (x: number) => act(() => run(SLIDE, 'onBegin', at(x)));
const shortHold = (x: number) => act(() => run(HOLD, 'onActivate', at(x)));
const longHold = (x: number) => act(() => run(MENU, 'onActivate', at(x)));
// Past the slop: the short hold gives up (canceled), the slide activates.
const slide = (x: number) =>
  act(() => {
    run(HOLD, 'onDeactivate', at(x, { canceled: true }));
    run(SLIDE, 'onActivate', at(x));
  });
const moveTo = (x: number) => act(() => run(SLIDE, 'onUpdate', at(x)));
// Finger up: a hold still on ends cleanly, and the slide finalizes.
const lift = (x: number, { held = false } = {}) =>
  act(() => {
    if (held) {
      run(HOLD, 'onDeactivate', at(x, { canceled: false }));
    }
    run(SLIDE, 'onFinalize', at(x, { canceled: !held }));
  });

const menuItemLabels = () =>
  screen
    .getAllByRole('menuitem')
    .map(item => within(item).getByText(/.+/).props.children);

// The name over the lifted tab: hidden from screen readers, which read the
// tab's own label.
const liftedLabel = (label: string) =>
  screen.queryByText(label, { includeHiddenElements: true });

beforeEach(() => {
  mockGestures = [];
  mockSetAppState.mockClear();
  mockUseConversations.mockReturnValue({
    conversations: [
      buildConversation(1, { lastUsed: '2026-12-01 10:00:00' }),
      buildConversation(2, { lastUsed: '2026-12-04 10:00:00', isPinned: true }),
      buildConversation(3, { lastUsed: '2026-12-03 10:00:00' }),
      buildConversation(4, { lastUsed: '2026-12-02 10:00:00' }),
    ],
  });
});

test('a tap on the other tab switches to it', async () => {
  const { navigateToTab } = await renderBar();

  await fireEvent.press(screen.getByLabelText('screens.voiceAssistant.title'));

  expect(navigateToTab).toHaveBeenCalledWith(VOICE.key);
});

test('sliding along the bar switches tabs under the finger', async () => {
  const { navigateToTab } = await renderBar();

  await touch(CHAT_X);
  await slide(CHAT_X + 12);
  expect(liftedLabel('navigation.tabs.chat')).toBeTruthy();
  expect(navigateToTab).not.toHaveBeenCalled();

  await moveTo(VOICE_X);
  expect(navigateToTab).toHaveBeenCalledWith(VOICE.key);
  expect(liftedLabel('screens.voiceAssistant.title')).toBeTruthy();

  await lift(VOICE_X);
  expect(screen.queryAllByRole('menuitem')).toHaveLength(0);
});

test('a slide that stays on the other tab switches to it', async () => {
  const { navigateToTab } = await renderBar();

  await touch(VOICE_X);
  await slide(VOICE_X + 12);
  expect(navigateToTab).toHaveBeenCalledWith(VOICE.key);
  expect(liftedLabel('screens.voiceAssistant.title')).toBeTruthy();

  await lift(VOICE_X + 12);
  expect(navigateToTab).toHaveBeenCalledTimes(1);
});

test('a slide that stays on the tab on screen switches nothing', async () => {
  const { emit, navigateToTab } = await renderBar();

  await touch(CHAT_X);
  await slide(CHAT_X + 12);
  await lift(CHAT_X + 12);

  expect(navigateToTab).not.toHaveBeenCalled();
  expect(emit).not.toHaveBeenCalled();
});

test('a short hold, then a slide, switches tabs too', async () => {
  const { navigateToTab } = await renderBar();

  await touch(CHAT_X);
  await shortHold(CHAT_X);
  expect(liftedLabel('navigation.tabs.chat')).toBeTruthy();

  await slide(CHAT_X + 12);
  await moveTo(VOICE_X);
  await lift(VOICE_X);

  expect(navigateToTab).toHaveBeenCalledTimes(1);
  expect(navigateToTab).toHaveBeenCalledWith(VOICE.key);
  expect(screen.queryAllByRole('menuitem')).toHaveLength(0);
});

test('a short hold let go in place selects that tab', async () => {
  const { navigateToTab } = await renderBar();

  await touch(VOICE_X);
  await shortHold(VOICE_X);
  await lift(VOICE_X, { held: true });

  expect(navigateToTab).toHaveBeenCalledWith(VOICE.key);
});

test('a long hold on the chat tab opens the latest conversations', async () => {
  const { navigateToTab } = await renderBar();

  await touch(CHAT_X);
  await shortHold(CHAT_X);
  await longHold(CHAT_X);

  // Open while the finger is still down.
  expect(menuItemLabels()).toEqual([
    'Conversation 4',
    'Conversation 3',
    'Conversation 2',
    'screens.drawerContent.newChat',
  ]);

  await lift(CHAT_X, { held: true });

  expect(navigateToTab).not.toHaveBeenCalled();
  expect(screen.getAllByRole('menuitem')).toHaveLength(4);
});

test('a long hold on the voice tab opens nothing', async () => {
  await renderBar();

  await touch(VOICE_X);
  await shortHold(VOICE_X);
  await longHold(VOICE_X);

  expect(screen.queryAllByRole('menuitem')).toHaveLength(0);
});

test('picking a conversation opens it on the chat tab', async () => {
  const { navigateToTab } = await renderBar(1);

  await touch(CHAT_X);
  await longHold(CHAT_X);
  await lift(CHAT_X, { held: true });
  await fireEvent.press(screen.getByText('Conversation 3'));

  expect(mockSetAppState).toHaveBeenCalledWith({
    modelIdInUse: 1,
    conversationIdInUse: 3,
  });
  expect(navigateToTab).toHaveBeenCalledWith(CHAT.key);
});

test('New Chat clears the conversation in use', async () => {
  await renderBar();

  await touch(CHAT_X);
  await longHold(CHAT_X);
  await lift(CHAT_X, { held: true });
  await fireEvent.press(screen.getByText('screens.drawerContent.newChat'));

  expect(mockSetAppState).toHaveBeenCalledWith({
    conversationIdInUse: undefined,
  });
});
