import React from 'react';
import { act, fireEvent, render } from '@testing-library/react-native';
import { EnrichedMarkdownText } from 'react-native-enriched-markdown';
import { StreamdownText } from 'react-native-streamdown';

import { insertConversation, insertMessage } from 'repositories';
import { mockListState, mockScrollToOffset } from 'jest/mock/node-modules';

import { ChatScreen } from '../ChatScreen';
import { useChatGeneration } from '../hooks/useChatGeneration';

// An answer streams in one flush every ~50 ms for as long as the model writes.
// Each flush used to land in the screen's message state, so the whole screen —
// every hook in it, every child handed a fresh inline prop — rendered again
// with every flush. Only the row being written changes, so only it should.

// The screens below render conversation 7, which the store must point at
// for a send to go through.
const mockAppState = { modelIdInUse: 0, conversationIdInUse: 7 };
jest.mock('database', () => ({
  getAppState: jest.fn(() => mockAppState),
  subscribeAppState: jest.fn(() => () => {}),
  setAppState: jest.fn(() => Promise.resolve()),
  DEFAULT_ASSISTANT_CONFIG: { thinking: true },
}));

const mockChat = {
  ask: jest.fn(),
  complete: jest.fn(),
  stopGeneration: jest.fn(),
  setChatHistory: jest.fn(),
  getChatHistory: jest.fn().mockResolvedValue([]),
  getTemplateVariables: jest.fn().mockResolvedValue({ enable_thinking: true }),
  setTemplateVariable: jest.fn(),
  setToolsEnabled: jest.fn(),
};
const mockSlot = () => ({
  ref: { current: undefined },
  create: jest.fn(),
  dispose: jest.fn(),
  borrow: jest.fn(),
});
const mockSlots = {
  chat: { ...mockSlot(), ref: { current: mockChat } },
  tts: mockSlot(),
  stt: mockSlot(),
  vad: mockSlot(),
};
jest.mock('services', () => ({
  ...jest.requireActual('services/webSearch'),
  ...jest.requireActual('services/ai/chatEngine'),
  useAiService: () => ({
    slots: mockSlots,
    chatPipeline: jest.requireActual('types').ModelPipeline.textGeneration,
    chatCanThink: true,
    chatThinkOpen: undefined,
    ttsState: 'notLoaded',
  }),
  AiModelState: {
    NotLoaded: 'notLoaded',
    Loading: 'loading',
    Ready: 'ready',
    Error: 'error',
  },
  subscribeToolInvocations: jest.fn(() => jest.fn()),
  settleConversationDigest: jest.fn(() => Promise.resolve()),
  updateConversationDigestInBackground: jest.fn(() => Promise.resolve()),
}));

jest.mock('../hooks/useWebSearchToggle', () => ({
  useWebSearchToggle: () => ({
    webSearch: {
      enabled: false,
      chatModel: undefined,
      embeddingModel: undefined,
      embeddingSlot: {},
    },
    toggle: jest.fn(),
    embeddingPrompt: { open: false, required: false, close: jest.fn() },
    chatModel: undefined,
    ramGB: undefined,
  }),
}));

jest.mock('repositories', () => ({
  insertConversation: jest.fn(),
  insertMessage: jest.fn(),
  getConversationDigest: jest.fn(() => Promise.resolve(null)),
  setConversationDigest: jest.fn(() => Promise.resolve()),
}));

// The screen calls this once per render and nothing else calls it, so its call
// count is the screen's render count.
jest.mock('../hooks/useChatGeneration', () => {
  const actual = jest.requireActual('../hooks/useChatGeneration');
  return { ...actual, useChatGeneration: jest.fn(actual.useChatGeneration) };
});

const screenRenders = () => jest.mocked(useChatGeneration).mock.calls.length;
const streamedText = () =>
  jest.mocked(StreamdownText).mock.lastCall?.[0].markdown;

// The screen holds back a flush until the last one is STREAM_RENDER_INTERVAL_MS
// old. The test owns the clock so every token is due at once: each one is a
// flush of its own, which is the case being measured.
let now = 1_000_000;
const tick = () => {
  now += 1000;
};

beforeEach(() => {
  jest.spyOn(Date, 'now').mockImplementation(() => now);
  jest.mocked(insertConversation).mockReset().mockResolvedValue(42);
  jest.mocked(insertMessage).mockReset().mockResolvedValue(1);
  jest.mocked(StreamdownText).mockClear();
  jest.mocked(EnrichedMarkdownText).mockClear();
  mockScrollToOffset.mockReset();
  mockListState.reset();
});

afterEach(() => {
  jest.mocked(Date.now).mockRestore();
});

type Screen = Awaited<ReturnType<typeof render>>;

const inputBar = (screen: Screen) =>
  screen.container.queryAll(node => node.type === 'InputBar')[0];

// Sends a message and answers it with a stream the test advances one token at
// a time.
const startTurn = async (tokens: string[]) => {
  const gates = tokens.map(token => {
    let release = () => {};
    const arrived = new Promise<void>(resolve => {
      release = resolve;
    });
    return { token, arrived, release };
  });
  mockChat.ask.mockImplementation(async function* () {
    for (const gate of gates) {
      await gate.arrived;
      tick();
      yield gate.token;
    }
  });

  const screen = await render(
    <ChatScreen
      conversationId={7}
      messages={[]}
      onConversationCreated={jest.fn()}
    />,
  );

  await act(() => inputBar(screen).props.onChangeText('Tell me a story'));
  let turn: Promise<void> | undefined;
  await act(async () => {
    turn = inputBar(screen).props.onSend();
  });

  const nextToken = (index: number) => act(async () => gates[index].release());
  const finish = () =>
    act(async () => {
      gates.forEach(gate => gate.release());
      await turn;
    });

  return { screen, nextToken, finish };
};

test('a streamed answer re-renders its own row, never the screen', async () => {
  const tokens = ['Once', ' upon', ' a', ' time', ' there', ' was'];
  const { nextToken, finish } = await startTurn(tokens);

  const rendersBeforeAnswer = screenRenders();
  let written = '';

  // All but the last: the stream ends with it, and so does the turn.
  for (const [index, token] of tokens.slice(0, -1).entries()) {
    await nextToken(index);
    written += token;

    // The row shows every flush...
    expect(streamedText()).toBe(written);
  }

  // ...while the screen around it sat still.
  expect(screenRenders()).toBe(rendersBeforeAnswer);

  await finish();
  written += tokens[tokens.length - 1];

  // The finished answer lands in the screen's own state, whole: the turn's end
  // renders the row again from its list item (no longer streaming), and the
  // store has let it go by then. The row keeps the view it streamed into.
  expect(jest.mocked(StreamdownText).mock.lastCall?.[0]).toEqual(
    expect.objectContaining({ markdown: written, streamingAnimation: false }),
  );
  expect(insertMessage).toHaveBeenLastCalledWith(
    expect.objectContaining({ role: 'assistant', content: written }),
  );
});

test('a streamed flush still carries a following reader down with it', async () => {
  const { screen, nextToken, finish } = await startTurn([
    'Once',
    ' upon',
    ' a time',
  ]);

  await nextToken(0);
  await act(() => mockListState.emitIsAtEnd(false));
  await fireEvent.press(
    screen.getByLabelText('components.scrollToBottomButton.label'),
  );

  mockScrollToOffset.mockClear();
  await nextToken(1);

  expect(mockScrollToOffset).toHaveBeenCalledWith(
    expect.objectContaining({ animated: false }),
  );

  await finish();
});
