import React from 'react';
import { Alert } from 'react-native';
import { fireEvent, render, act } from '@testing-library/react-native';
import { EnrichedMarkdownText } from 'react-native-enriched-markdown';
import { Prompt } from 'react-native-nobodywho';
import { deleteAsync, getInfoAsync } from 'expo-file-system/legacy';
import { activateKeepAwakeAsync, deactivateKeepAwake } from 'expo-keep-awake';

import {
  getConversationDigest,
  insertConversation,
  insertMessage,
  setConversationDigest,
} from 'repositories';
import {
  prepareWebSearchTurn,
  restoreChatForTurn,
  restoreWebSearchTurn,
  subscribeToolInvocations,
  updateConversationDigestInBackground,
} from 'services';
import { setAppState, subscribeAppState } from 'database';
import { implicitThinkOpen, log } from 'helpers';
import type { ImplicitThinkOpen } from 'helpers';
import { DisplayMessage, Model, ModelPipeline, ToolInvocation } from 'types';
import {
  mockGetDocumentAsync,
  mockImageSaveAsync,
  mockLaunchImageLibraryAsync,
  mockClearCaches,
  mockKeyboardDismiss,
  mockListState,
  mockScrollToOffset,
  mockListScrollToEnd,
  mockScrollToIndex,
} from 'jest/mock/node-modules';

import { ChatScreen } from '../ChatScreen';

const mockGetInfo = getInfoAsync as jest.Mock;
const mockUnlink = deleteAsync as jest.Mock;

// ChatScreen reads getAppState()/subscribeAppState() from the store and `chat`
// from the service; mock both so handleSend can run without the real model/db.
// getAppState must return a stable reference — useAppState() feeds it to
// useSyncExternalStore, which loops if the snapshot identity changes each call.
// Mutable so a test can switch thinking off; read lazily by the mock below.
// conversationIdInUse is the conversation the user has open: ChatRoot only
// hands the screen a conversation once it matches, so a test rendering another
// one sets it too (see openConversation).
const mockAppState: {
  modelIdInUse: number;
  conversationIdInUse?: number;
  assistantConfig?: { thinking: boolean };
} = { modelIdInUse: 0 };

// What ChatRoot does with a conversation the screen created (or one it
// opens): makes it the one in use.
const openConversation = (id: number | undefined) => {
  mockAppState.conversationIdInUse = id;
};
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
// Stable ref (like the real AiService) so a test can swap chat.current mid-stream.
const mockChatRef: { current: typeof mockChat | undefined } = {
  current: mockChat,
};
// Drives which modalities ChatScreen offers for the loaded model.
let mockChatPipeline: ModelPipeline = ModelPipeline.textGeneration;
// Set when the loaded model's template prefills the opening reasoning tag.
let mockChatThinkOpen: ImplicitThinkOpen | undefined;
// Whether the loaded model can reason at all (offers the thinking switch).
let mockChatCanThink = true;
// Built once, not per useAiService() call: the real provider hands down slots
// whose identity is stable.
const mockSlots = {
  chat: {
    ref: mockChatRef,
    create: jest.fn(),
    dispose: jest.fn(),
    borrow: jest.fn(),
  },
  tts: {
    ref: { current: undefined },
    create: jest.fn(),
    dispose: jest.fn(),
    borrow: jest.fn(),
  },
  stt: {
    ref: { current: undefined },
    create: jest.fn(),
    dispose: jest.fn(),
    borrow: jest.fn(),
  },
  vad: {
    ref: { current: undefined },
    create: jest.fn(),
    dispose: jest.fn(),
    borrow: jest.fn(),
  },
};
jest.mock('services', () => ({
  ...jest.requireActual('services/webSearch'),
  ...jest.requireActual('services/ai/chatEngine'),
  ...jest.requireActual('services/chatFailureMessage'),
  useAiService: () => ({
    slots: mockSlots,
    chatPipeline: mockChatPipeline,
    chatCanThink: mockChatCanThink,
    chatThinkOpen: mockChatThinkOpen,
    ttsState: 'notLoaded',
  }),
  AiModelState: {
    NotLoaded: 'notLoaded',
    Loading: 'loading',
    Ready: 'ready',
    Error: 'error',
  },
  subscribeToolInvocations: jest.fn(() => jest.fn()),
  prepareWebSearchTurn: jest.fn(),
  restoreChatForTurn: jest.fn(),
  restoreWebSearchTurn: jest.fn(),
  settleConversationDigest: jest.fn(() => Promise.resolve()),
  updateConversationDigestInBackground: jest.fn(() => Promise.resolve()),
}));

// Web search is off unless a test turns it on; the search itself is stubbed
// (its pipeline has its own suite under services/webSearch).
let mockWebSearchEnabled = false;
jest.mock('../hooks/useWebSearchToggle', () => ({
  useWebSearchToggle: () => ({
    webSearch: {
      enabled: mockWebSearchEnabled,
      chatModel: { id: 0, name: 'Chat model', family: 'qwen', parts: [] },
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

// Host stub for the camera sheet, so a test can hand ChatScreen a captured photo
// through the onCapture prop it passes down.
jest.mock('../components/CameraCaptureModal/CameraCaptureModal', () => ({
  CameraCaptureModal: 'CameraCaptureModal',
}));

const mockPrepareWebSearchTurn = prepareWebSearchTurn as jest.Mock;
const mockRestoreChatForTurn = restoreChatForTurn as jest.Mock;
const mockRestoreWebSearchTurn = restoreWebSearchTurn as jest.Mock;
const mockInsertConversation = insertConversation as jest.Mock;
const mockInsertMessage = insertMessage as jest.Mock;
const mockSubscribeToolInvocations = subscribeToolInvocations as jest.Mock;

// A finished stream that yields two tokens.
const stream = async function* () {
  yield 'Hello';
  yield ' world';
};

beforeEach(() => {
  mockWebSearchEnabled = false;
  mockPrepareWebSearchTurn.mockReset();
  mockRestoreChatForTurn.mockReset().mockResolvedValue(undefined);
  mockRestoreWebSearchTurn.mockReset().mockResolvedValue(undefined);
  mockChat.complete.mockReset().mockImplementation(async () => stream());
  mockChatThinkOpen = undefined;
  mockChatCanThink = true;
  delete mockAppState.assistantConfig;
  // The conversation most tests render.
  openConversation(7);
  mockChat.setTemplateVariable.mockClear();
  mockChatRef.current = mockChat;
  mockChat.ask.mockReset().mockImplementation(async () => stream());
  mockChatPipeline = ModelPipeline.textGeneration;
  mockLaunchImageLibraryAsync.mockReset().mockResolvedValue({
    canceled: false,
    assets: [{ uri: 'file:///tmp/IMG_0001.jpg', fileName: 'IMG_0001.jpg' }],
  });
  mockGetDocumentAsync.mockReset().mockResolvedValue({
    canceled: false,
    assets: [{ uri: 'file:///tmp/clip.mp3', name: 'clip.mp3' }],
  });
  mockImageSaveAsync.mockReset().mockResolvedValue({
    uri: 'file:///tmp/IMG_0111.png',
  });
  mockInsertConversation.mockReset().mockResolvedValue(42);
  // A written message resolves to its new id; the delete tests below switch it
  // to undefined, which is how the insert reports a vanished conversation.
  mockInsertMessage.mockReset().mockResolvedValue(1);
  mockGetInfo.mockReset().mockResolvedValue({ exists: false });
  mockUnlink.mockReset();
  mockClearCaches.mockReset();
  mockScrollToIndex.mockReset();
  mockScrollToOffset.mockReset();
  mockListScrollToEnd.mockReset();
  mockKeyboardDismiss.mockClear();
  mockListState.reset();
});

type Screen = Awaited<ReturnType<typeof render>>;

// The InputBar stub is a host element carrying the props ChatScreen hands it.
const inputBar = (screen: Screen) =>
  screen.container.queryAll(node => node.type === 'InputBar')[0];

const send = async (screen: Screen, text: string): Promise<void> => {
  await act(() => inputBar(screen).props.onChangeText(text));
  await act(async () => {
    await inputBar(screen).props.onSend();
  });
};

test('first send creates a conversation, persists both messages and notifies', async () => {
  openConversation(undefined);
  const onConversationCreated = jest.fn();
  const screen = await render(
    <ChatScreen
      conversationId={undefined}
      messages={[]}
      onConversationCreated={onConversationCreated}
    />,
  );

  await send(screen, 'Hi there');

  expect(mockInsertConversation).toHaveBeenCalledWith({
    title: 'Hi there',
    modelId: 0,
  });
  expect(mockInsertMessage).toHaveBeenCalledTimes(2);
  expect(mockInsertMessage).toHaveBeenNthCalledWith(1, {
    conversationId: 42,
    role: 'user',
    content: 'Hi there',
    documentsPath: [],
  });
  expect(mockInsertMessage).toHaveBeenNthCalledWith(
    2,
    expect.objectContaining({
      conversationId: 42,
      role: 'assistant',
      content: 'Hello world',
      documentsPath: [],
      timeToFirstToken: expect.any(Number),
      tokensPerSecond: expect.any(Number),
    }),
  );
  expect(onConversationCreated).toHaveBeenCalledWith(42);
});

test('a second send appends to the same conversation without creating another', async () => {
  openConversation(undefined);
  const screen = await render(
    <ChatScreen
      conversationId={undefined}
      messages={[]}
      onConversationCreated={openConversation}
    />,
  );

  await send(screen, 'first');
  mockInsertConversation.mockClear();
  mockInsertMessage.mockClear();

  await send(screen, 'second');

  expect(mockInsertConversation).not.toHaveBeenCalled();
  expect(mockInsertMessage).toHaveBeenNthCalledWith(
    1,
    expect.objectContaining({
      conversationId: 42,
      role: 'user',
      content: 'second',
    }),
  );
});

test('an existing conversation never creates a new one', async () => {
  const screen = await render(
    <ChatScreen
      conversationId={7}
      messages={[]}
      onConversationCreated={jest.fn()}
    />,
  );

  await send(screen, 'hello');

  expect(mockInsertConversation).not.toHaveBeenCalled();
  expect(mockInsertMessage).toHaveBeenNthCalledWith(
    1,
    expect.objectContaining({ conversationId: 7 }),
  );
});

test('persists the user message before generation starts (crash-safety)', async () => {
  let userPersistedBeforeFirstToken = false;
  mockChat.ask.mockImplementation(() =>
    (async function* () {
      userPersistedBeforeFirstToken = mockInsertMessage.mock.calls.some(
        ([m]) => m.role === 'user' && m.content === 'Keep me',
      );
      yield 'ok';
    })(),
  );

  const screen = await render(
    <ChatScreen
      conversationId={7}
      messages={[]}
      onConversationCreated={jest.fn()}
    />,
  );

  await send(screen, 'Keep me');

  expect(userPersistedBeforeFirstToken).toBe(true);
});

test('records tokens/sec and time-to-first-token on the assistant message', async () => {
  const screen = await render(
    <ChatScreen
      conversationId={7}
      messages={[]}
      onConversationCreated={jest.fn()}
    />,
  );

  await send(screen, 'metrics please');

  const assistantCall = mockInsertMessage.mock.calls.find(
    ([m]) => m.role === 'assistant',
  );
  expect(assistantCall?.[0]).toEqual(
    expect.objectContaining({
      tokensPerSecond: expect.any(Number),
      timeToFirstToken: expect.any(Number),
    }),
  );
});

test('a vision/hearing send attaches a picked image + audio as a Prompt', async () => {
  // An image+audio model is loaded, so both attach buttons are offered.
  mockChatPipeline = ModelPipeline.imageAudioTextToText;

  const screen = await render(
    <ChatScreen
      conversationId={7}
      messages={[]}
      onConversationCreated={jest.fn()}
    />,
  );

  // Pick an image and an audio file (pickers mocked), then send.
  await act(async () => {
    await inputBar(screen).props.onAttachImage();
  });
  await act(async () => {
    await inputBar(screen).props.onAttachAudio();
  });
  await send(screen, 'what is this');

  // The chat received a Prompt of text + image + audio parts, each pointing at
  // the persisted copy (under message-documents) with its extension preserved.
  expect(mockChat.ask).toHaveBeenCalledTimes(1);
  const promptArg = mockChat.ask.mock.calls[0][0];
  expect(promptArg).toBeInstanceOf(Prompt);
  expect(promptArg.parts).toEqual([
    { kind: 'text', content: 'what is this' },
    { kind: 'image', path: expect.stringContaining('IMG_0001') },
    { kind: 'audio', path: expect.stringContaining('clip') },
  ]);

  // The persisted user message records both document paths.
  const userCall = mockInsertMessage.mock.calls.find(
    ([m]) => m.role === 'user',
  );
  expect(userCall?.[0].documentsPath).toEqual([
    expect.stringContaining('IMG_0001'),
    expect.stringContaining('clip'),
  ]);
});

test('audio-only document picker restricts to audio MIME types', async () => {
  mockChatPipeline = ModelPipeline.audioTextToText;

  const screen = await render(
    <ChatScreen
      conversationId={7}
      messages={[]}
      onConversationCreated={jest.fn()}
    />,
  );

  await act(async () => {
    await inputBar(screen).props.onAttachAudio();
  });
  await send(screen, 'what do you hear');

  // The picker was constrained to audio files.
  expect(mockGetDocumentAsync).toHaveBeenCalledWith(
    expect.objectContaining({
      type: ['audio/mpeg', 'audio/wav', 'audio/x-wav'],
    }),
  );

  // The Prompt carries text + audio only — no image part.
  const promptArg = mockChat.ask.mock.calls[0][0];
  expect(promptArg).toBeInstanceOf(Prompt);
  expect(promptArg.parts).toEqual([
    { kind: 'text', content: 'what do you hear' },
    { kind: 'audio', path: expect.stringContaining('clip') },
  ]);

  // Only the audio path is persisted.
  const userCall = mockInsertMessage.mock.calls.find(
    ([m]) => m.role === 'user',
  );
  expect(userCall?.[0].documentsPath).toEqual([
    expect.stringContaining('clip'),
  ]);
});

test('an imported image is re-encoded to a compressed JPEG before attaching', async () => {
  mockChatPipeline = ModelPipeline.imageTextToText;
  mockLaunchImageLibraryAsync.mockResolvedValue({
    canceled: false,
    assets: [
      {
        uri: 'file:///tmp/IMG_0111.heic',
        fileName: 'IMG_0111.heic',
        mimeType: 'image/heic',
      },
    ],
  });

  const screen = await render(
    <ChatScreen
      conversationId={7}
      messages={[]}
      onConversationCreated={jest.fn()}
    />,
  );

  await act(async () => {
    await inputBar(screen).props.onAttachImage();
  });
  await send(screen, 'what is this');

  // Every image is re-encoded to a compressed JPEG (which also transcodes HEIC,
  // a format the loader can't decode), so the attached path is the .jpg, never
  // the .heic.
  expect(mockImageSaveAsync).toHaveBeenCalledWith(
    expect.objectContaining({ format: 'jpeg' }),
  );
  const promptArg = mockChat.ask.mock.calls[0][0];
  expect(promptArg.parts[1]).toEqual({
    kind: 'image',
    path: expect.stringContaining('.jpg'),
  });
  expect(promptArg.parts[1].path).not.toContain('.heic');
});

test('a photo captured from the camera is downscaled and attached as an image', async () => {
  mockChatPipeline = ModelPipeline.imageTextToText;

  const screen = await render(
    <ChatScreen
      conversationId={7}
      messages={[]}
      onConversationCreated={jest.fn()}
    />,
  );

  // Simulate the camera sheet returning a large captured photo.
  await act(async () => {
    const [camera] = screen.container.queryAll(
      node => node.type === 'CameraCaptureModal',
    );
    await camera.props.onCapture({
      uri: 'file:///tmp/CAPTURE_123.jpg',
      width: 4000,
      height: 3000,
    });
  });
  await send(screen, 'what is this');

  // It was re-encoded to a compressed JPEG (and resized, since it exceeded the
  // cap) and sent as an image part pointing at the persisted copy.
  expect(mockImageSaveAsync).toHaveBeenCalledWith(
    expect.objectContaining({ format: 'jpeg' }),
  );
  const promptArg = mockChat.ask.mock.calls[0][0];
  expect(promptArg).toBeInstanceOf(Prompt);
  expect(promptArg.parts).toEqual([
    { kind: 'text', content: 'what is this' },
    { kind: 'image', path: expect.stringContaining('CAPTURE_123') },
  ]);
});

test('deselecting an attached image deletes its unsent copy from disk', async () => {
  mockChatPipeline = ModelPipeline.imageTextToText;
  mockGetInfo.mockResolvedValue({ exists: true }); // the message-documents dir + copy exist

  const screen = await render(
    <ChatScreen
      conversationId={7}
      messages={[]}
      onConversationCreated={jest.fn()}
    />,
  );
  const bar = () => inputBar(screen);

  // Attach (copies into message-documents), then tap again to deselect.
  await act(async () => {
    await bar().props.onAttachImage();
  });
  await act(async () => {
    await bar().props.onAttachImage();
  });

  // The orphaned copy (named from the picked IMG_0001) is unlinked, and nothing
  // is sent when the user then sends a plain-text message.
  expect(mockUnlink).toHaveBeenCalledWith(expect.stringContaining('IMG_0001'), {
    idempotent: true,
  });
  await send(screen, 'never mind');
  expect(mockChat.ask).toHaveBeenCalledWith('never mind');
});

test('an unsent attachment is deleted when the screen unmounts', async () => {
  mockChatPipeline = ModelPipeline.imageTextToText;
  mockGetInfo.mockResolvedValue({ exists: true });

  const screen = await render(
    <ChatScreen
      conversationId={7}
      messages={[]}
      onConversationCreated={jest.fn()}
    />,
  );

  await act(async () => {
    await inputBar(screen).props.onAttachImage();
  });
  await screen.unmount();

  expect(mockUnlink).toHaveBeenCalledWith(expect.stringContaining('IMG_0001'), {
    idempotent: true,
  });
});

test('a sent attachment is NOT deleted on unmount (the message owns it)', async () => {
  mockChatPipeline = ModelPipeline.imageTextToText;
  mockGetInfo.mockResolvedValue({ exists: true });

  const screen = await render(
    <ChatScreen
      conversationId={7}
      messages={[]}
      onConversationCreated={jest.fn()}
    />,
  );

  await act(async () => {
    await inputBar(screen).props.onAttachImage();
  });
  await send(screen, 'what is this');
  mockUnlink.mockClear();
  await screen.unmount();

  // The image was sent (persisted into the message), so its copy survives.
  expect(mockUnlink).not.toHaveBeenCalled();
});

test('cancelling the image picker attaches nothing', async () => {
  mockChatPipeline = ModelPipeline.imageTextToText;
  mockLaunchImageLibraryAsync.mockResolvedValue({
    canceled: true,
    assets: null,
  });

  const screen = await render(
    <ChatScreen
      conversationId={7}
      messages={[]}
      onConversationCreated={jest.fn()}
    />,
  );

  await act(async () => {
    await inputBar(screen).props.onAttachImage();
  });
  await send(screen, 'hello');

  // A bare string prompt and no document paths persisted.
  expect(mockChat.ask).toHaveBeenCalledWith('hello');
  const userCall = mockInsertMessage.mock.calls.find(
    ([m]) => m.role === 'user',
  );
  expect(userCall?.[0].documentsPath).toEqual([]);
});

test('a failing image picker alerts with the error and attaches nothing', async () => {
  mockChatPipeline = ModelPipeline.imageTextToText;
  const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
  mockLaunchImageLibraryAsync.mockRejectedValue(new Error('no photo access'));

  const screen = await render(
    <ChatScreen
      conversationId={7}
      messages={[]}
      onConversationCreated={jest.fn()}
    />,
  );

  await act(async () => {
    await inputBar(screen).props.onAttachImage();
  });

  expect(alert).toHaveBeenCalledWith(
    'common.somethingWentWrong',
    'screens.chat.attachmentFailedMessage',
  );

  // The failure is surfaced, not attached: the send stays a bare text prompt.
  await send(screen, 'hello');
  expect(mockChat.ask).toHaveBeenCalledWith('hello');
  alert.mockRestore();
});

test('a plain text send carries no documents even when multimodal is ready', async () => {
  // Multimodal model loaded, but the user never tapped attach.
  mockChatPipeline = ModelPipeline.imageAudioTextToText;

  const screen = await render(
    <ChatScreen
      conversationId={7}
      messages={[]}
      onConversationCreated={jest.fn()}
    />,
  );

  await send(screen, 'just text');

  // A bare string prompt, not a Prompt, and no document paths persisted.
  expect(mockChat.ask).toHaveBeenCalledWith('just text');
  const userCall = mockInsertMessage.mock.calls.find(
    ([m]) => m.role === 'user',
  );
  expect(userCall?.[0].documentsPath).toEqual([]);
});

test('a chat released mid-stream keeps the partial answer and notes the stop', async () => {
  // The chat slot is disposed — its ref nulled — after the first token, as
  // going to the background does. The conversation reloads from the database
  // on the way back, so an answer that isn't written there is lost.
  mockChat.ask.mockImplementation(() =>
    (async function* () {
      yield 'partial';
      mockChatRef.current = undefined;
      yield 'ignored after release';
    })(),
  );

  const screen = await render(
    <ChatScreen
      conversationId={7}
      messages={[]}
      onConversationCreated={jest.fn()}
    />,
  );

  await send(screen, 'hi');

  const written = mockInsertMessage.mock.calls.map(([m]) => [
    m.role,
    m.content,
  ]);
  expect(written).toEqual([
    ['user', 'hi'],
    ['assistant', 'partial'],
    ['system', 'screens.chat.generation.stopped'],
  ]);
  expect(inputBar(screen).props.isStreaming).toBe(false);
});

test('a chat released under a failing stream notes a stop, not a failure', async () => {
  // A destroyed native chat can fail the pending read instead of ending it.
  mockChat.ask.mockImplementation(() =>
    (async function* () {
      yield 'partial';
      mockChatRef.current = undefined;
      throw new Error('chat destroyed');
    })(),
  );

  const screen = await render(
    <ChatScreen
      conversationId={7}
      messages={[]}
      onConversationCreated={jest.fn()}
    />,
  );

  await send(screen, 'hi');

  const written = mockInsertMessage.mock.calls.map(([m]) => [
    m.role,
    m.content,
  ]);
  expect(written).toEqual([
    ['user', 'hi'],
    ['assistant', 'partial'],
    ['system', 'screens.chat.generation.stopped'],
  ]);
});

test('stopping mid-stream persists the partial answer and a "stopped" system message', async () => {
  const screen = await render(
    <ChatScreen
      conversationId={7}
      messages={[]}
      onConversationCreated={jest.fn()}
    />,
  );
  // The user taps Stop right after the first token streams in.
  mockChat.ask.mockImplementation(() =>
    (async function* () {
      yield 'partial';
      inputBar(screen).props.onStop();
    })(),
  );

  await send(screen, 'hi');

  const roles = mockInsertMessage.mock.calls.map(([m]) => m.role);
  expect(roles).toEqual(['user', 'assistant', 'system']);
  const systemCall = mockInsertMessage.mock.calls.find(
    ([m]) => m.role === 'system',
  );
  expect(systemCall?.[0]).toMatchObject({
    role: 'system',
    content: 'screens.chat.generation.stopped',
  });
});

test('a generation error persists the partial answer and a "failed" system message', async () => {
  mockChat.ask.mockImplementation(() =>
    (async function* () {
      yield 'partial';
      throw new Error('boom');
    })(),
  );

  const screen = await render(
    <ChatScreen
      conversationId={7}
      messages={[]}
      onConversationCreated={jest.fn()}
    />,
  );

  await send(screen, 'hi');

  const systemCall = mockInsertMessage.mock.calls.find(
    ([m]) => m.role === 'system',
  );
  expect(systemCall?.[0]).toMatchObject({
    role: 'system',
    content: 'screens.chat.generation.failed',
  });
  expect(log).toHaveBeenCalledWith(
    'ChatScreen generation failed',
    expect.any(Error),
    { capture: true },
  );
});

test('a failed prefill (ask rejects) persists a "failed" system message and no answer', async () => {
  mockChat.ask.mockRejectedValue(new Error('prefill failed'));

  const screen = await render(
    <ChatScreen
      conversationId={7}
      messages={[]}
      onConversationCreated={jest.fn()}
    />,
  );

  await send(screen, 'hi');

  const roles = mockInsertMessage.mock.calls.map(([m]) => m.role);
  expect(roles).toEqual(['user', 'system']);
  expect(mockInsertMessage.mock.calls[1]?.[0]).toMatchObject({
    role: 'system',
    content: 'screens.chat.generation.failed',
  });
});

test.each([
  ['refused', 'screens.chat.generation.refused'],
  ['contextExceeded', 'screens.chat.generation.contextExceeded'],
  ['contextTooSmall', 'screens.chat.generation.contextTooSmall'],
  ['rateLimited', 'screens.chat.generation.rateLimited'],
  ['unavailable', 'screens.chat.generation.unavailable'],
] as const)(
  'a %s engine error persists its own system message',
  async (kind, message) => {
    const { ChatEngineError } = jest.requireActual('services/ai/chatEngine');
    mockChat.ask.mockImplementation(() =>
      (async function* () {
        yield 'partial';
        throw new ChatEngineError(kind, 'native said no');
      })(),
    );

    const screen = await render(
      <ChatScreen
        conversationId={7}
        messages={[]}
        onConversationCreated={jest.fn()}
      />,
    );

    await send(screen, 'hi');

    const systemCall = mockInsertMessage.mock.calls.find(
      ([m]) => m.role === 'system',
    );
    expect(systemCall?.[0]).toMatchObject({ role: 'system', content: message });
    expect(log).toHaveBeenLastCalledWith(
      'ChatScreen generation failed',
      expect.any(ChatEngineError),
      { capture: false },
    );
  },
);

describe('a turn cut short after calling tools', () => {
  const weather: ToolInvocation = {
    name: 'get_weather',
    arguments: { city: 'Paris' },
    result: '{"temperatureCelsius":12}',
  };

  // The tool runs in JS while the native worker waits on its result, so the
  // invocation is reported from inside the stream, before it ends.
  let reportInvocation: (invocation: ToolInvocation) => void;

  beforeEach(() => {
    mockSubscribeToolInvocations.mockImplementationOnce(listener => {
      reportInvocation = listener;
      return jest.fn();
    });
  });

  const persisted = () =>
    mockInsertMessage.mock.calls.map(([m]) => ({
      role: m.role,
      content: m.content,
      ...(m.toolInvocations ? { toolInvocations: m.toolInvocations } : {}),
    }));

  test('stopping during a slow tool keeps its block though no text came', async () => {
    const screen = await render(
      <ChatScreen
        conversationId={7}
        messages={[]}
        onConversationCreated={jest.fn()}
      />,
    );
    // Stop lands while the fetch runs; the stream only ends once the result is
    // back, with no token streamed either side of the call.
    mockChat.ask.mockImplementation(() =>
      (async function* () {
        inputBar(screen).props.onStop();
        reportInvocation(weather);
      })(),
    );

    await send(screen, 'weather in Paris?');

    expect(persisted()).toEqual([
      { role: 'user', content: 'weather in Paris?' },
      { role: 'assistant', content: '', toolInvocations: [weather] },
      { role: 'system', content: 'screens.chat.generation.stopped' },
    ]);
    expect(screen.getByText('get_weather')).toBeTruthy();
  });

  test('a context overflow after a tool result keeps the block, not the bare reasoning tag', async () => {
    // The template opens the reasoning at the turn and after each tool result,
    // so the turn holds two opening tags and nothing else when it fails.
    mockChatThinkOpen = implicitThinkOpen(
      { family: 'LFM2.5', parameterCountBillions: 1.2 } as Model,
      true,
    );
    const { ChatEngineError } = jest.requireActual('services/ai/chatEngine');
    mockChat.ask.mockImplementation(() =>
      (async function* () {
        reportInvocation(weather);
        throw new ChatEngineError('contextExceeded', 'prompt too long');
      })(),
    );

    const screen = await render(
      <ChatScreen
        conversationId={7}
        messages={[]}
        onConversationCreated={jest.fn()}
      />,
    );

    await send(screen, 'weather in Paris?');

    expect(persisted()).toEqual([
      { role: 'user', content: 'weather in Paris?' },
      { role: 'assistant', content: '', toolInvocations: [weather] },
      { role: 'system', content: 'screens.chat.generation.contextExceeded' },
    ]);
    expect(screen.getByText('get_weather')).toBeTruthy();
  });
});

// Delete Chat halts generation and deletes the conversation without waiting for
// the turn to settle (see DrawerNavigator), so the rest of a turn can run with
// its conversation already gone. insertMessage guards itself on the parent row
// with an EXISTS, so a vanished conversation resolves to undefined instead of
// raising the `FOREIGN KEY constraint failed` an unguarded insert would.
const deleteConversationMidStream = () => {
  mockInsertMessage.mockResolvedValue(undefined);
};

// Which writes actually landed. Every write is still attempted after a delete —
// the attempt is what discovers the row is gone — so asking whether
// insertMessage was called no longer says whether anything was stored. A call
// resolving to undefined hit the EXISTS guard and wrote nothing.
const persistedRoles = async (): Promise<string[]> => {
  const ids = await Promise.all(
    mockInsertMessage.mock.results.map(result => result.value),
  );
  return ids.flatMap((id, i) =>
    id === undefined ? [] : [mockInsertMessage.mock.calls[i][0].role],
  );
};

test('a delete mid-stream drops the answer instead of writing it into rows that are gone', async () => {
  const screen = await render(
    <ChatScreen
      conversationId={7}
      messages={[]}
      onConversationCreated={jest.fn()}
    />,
  );
  mockChat.ask.mockImplementation(() =>
    (async function* () {
      yield 'partial';
      deleteConversationMidStream();
    })(),
  );

  // A throw here would escape handleSend, which nothing awaits in the app.
  await send(screen, 'hi');

  // Only the user message, written before the delete, made it to the database.
  expect(await persistedRoles()).toEqual(['user']);
  // And the turn released the input bar rather than leaving it mid-answer.
  expect(inputBar(screen).props.isStreaming).toBe(false);
});

test('a delete after Stop leaves no "stopped" note behind', async () => {
  const screen = await render(
    <ChatScreen
      conversationId={7}
      messages={[]}
      onConversationCreated={jest.fn()}
    />,
  );
  mockChat.ask.mockImplementation(() =>
    (async function* () {
      yield 'partial';
      inputBar(screen).props.onStop();
      deleteConversationMidStream();
    })(),
  );

  await send(screen, 'hi');

  // The note belongs to a conversation that no longer exists, so it is neither
  // persisted nor appended to the chat that replaced it on screen.
  expect(await persistedRoles()).not.toContain('system');
  expect(screen.queryByText('screens.chat.generation.stopped')).toBeNull();
});

test('a conversation deleted before the first write is never asked for an answer', async () => {
  deleteConversationMidStream();

  const screen = await render(
    <ChatScreen
      conversationId={7}
      messages={[]}
      onConversationCreated={jest.fn()}
    />,
  );

  await send(screen, 'hi');

  // The question is attempted — that attempt is what discovers the row is gone
  // — but it stores nothing, and nothing follows it.
  expect(mockInsertMessage).toHaveBeenCalledTimes(1);
  expect(await persistedRoles()).toEqual([]);
  // Nothing could hold the answer, so the model is not put to work for it.
  expect(mockChat.ask).not.toHaveBeenCalled();
  expect(inputBar(screen).props.isStreaming).toBe(false);
});

test('a model deleted before the first send drops the turn instead of stranding it', async () => {
  openConversation(undefined);
  // conversations.model_id is a foreign key, and modelIdInUse can outlive the
  // row it names (a delete that fails part-way leaves it dangling until the
  // next launch sweeps it). insertConversation guards on the model still
  // existing, so it resolves to undefined here rather than raising
  // `FOREIGN KEY constraint failed` out of a handleSend nothing awaits.
  mockInsertConversation.mockResolvedValue(undefined);
  const onConversationCreated = jest.fn();

  const screen = await render(
    <ChatScreen
      conversationId={undefined}
      messages={[]}
      onConversationCreated={onConversationCreated}
    />,
  );

  await send(screen, 'hi');

  expect(mockInsertMessage).not.toHaveBeenCalled();
  expect(mockChat.ask).not.toHaveBeenCalled();
  expect(onConversationCreated).not.toHaveBeenCalled();
  // The optimistic question and its empty answer are taken back off screen,
  // and the input bar is released rather than left mid-answer forever.
  expect(screen.queryByText('hi')).toBeNull();
  expect(inputBar(screen).props.isStreaming).toBe(false);
});

test('a persistence failure that is not a delete still finishes the turn', async () => {
  // A write can fail with the conversation intact (a closed database on the way
  // to the background, a full disk). The answer stays on screen and the turn
  // ends normally instead of the failure cascading out of handleSend.
  mockInsertMessage.mockRejectedValue(new Error('disk I/O error'));
  jest.mocked(EnrichedMarkdownText).mockClear();

  const screen = await render(
    <ChatScreen
      conversationId={7}
      messages={[]}
      onConversationCreated={jest.fn()}
    />,
  );

  await send(screen, 'hi');

  // The last row is the finished answer, rendered as markdown.
  expect(jest.mocked(EnrichedMarkdownText).mock.lastCall?.[0].markdown).toBe(
    'Hello world',
  );
  expect(inputBar(screen).props.isStreaming).toBe(false);
});

test('puts the keyboard away when a message is sent', async () => {
  const screen = await render(
    <ChatScreen
      conversationId={7}
      messages={[]}
      onConversationCreated={jest.fn()}
    />,
  );

  expect(mockKeyboardDismiss).not.toHaveBeenCalled();

  await send(screen, 'hi');

  // The answer is about to take over the screen, so the keyboard goes away as
  // part of sending rather than as a side effect of whatever scrolls next.
  expect(mockKeyboardDismiss).toHaveBeenCalled();
});

test('leaves the keyboard alone when there is nothing to send', async () => {
  const screen = await render(
    <ChatScreen
      conversationId={7}
      messages={[]}
      onConversationCreated={jest.fn()}
    />,
  );

  await act(async () => {
    await inputBar(screen).props.onSend();
  });

  expect(mockKeyboardDismiss).not.toHaveBeenCalled();
});

// --- Anchoring the sent message --------------------------------------------

// The legend-list mock hangs the anchoring props on a `LegendList` wrapper.
const listProps = (screen: Screen) =>
  screen.container.queryAll(node => node.type === 'LegendList')[0].props;

test('sending anchors the new message and rides it to the top', async () => {
  const screen = await render(
    <ChatScreen
      conversationId={7}
      messages={[]}
      onConversationCreated={jest.fn()}
    />,
  );

  await send(screen, 'hi');

  // The user message landed at index 0, so that row is the one held at the top,
  // with blank space reserved below it for the reply.
  expect(listProps(screen).anchoredEndSpace).toEqual(
    expect.objectContaining({ anchorIndex: 0 }),
  );
  // The scroll targets the row itself, not the end of the content: the end
  // moves as the reserved space shrinks and as the composer's inset drops when
  // the field snaps back to one line, and a list pinned there goes with it.
  // The first message of a conversation jumps: there is nothing to slide past.
  expect(mockScrollToIndex).toHaveBeenCalledWith({
    index: 0,
    viewPosition: 0,
    viewOffset: 12,
    animated: false,
  });
});

test('a later send anchors that message and animates the ride up', async () => {
  const screen = await render(
    <ChatScreen
      conversationId={7}
      messages={[
        { role: 'user', content: 'first' },
        { role: 'assistant', content: 'answer' },
      ]}
      onConversationCreated={jest.fn()}
    />,
  );

  await send(screen, 'second');

  expect(listProps(screen).anchoredEndSpace).toEqual(
    expect.objectContaining({ anchorIndex: 2 }),
  );
  expect(mockScrollToIndex).toHaveBeenCalledWith({
    index: 2,
    viewPosition: 0,
    viewOffset: 12,
    animated: true,
  });
});

test('a message with an attachment anchors uncapped', async () => {
  mockChatPipeline = ModelPipeline.imageAudioTextToText;

  const screen = await render(
    <ChatScreen
      conversationId={7}
      messages={[]}
      onConversationCreated={jest.fn()}
    />,
  );

  await act(async () => {
    await inputBar(screen).props.onAttachImage();
  });
  await send(screen, 'what is this');

  // An image row is taller than the text cap; capping it would park the middle
  // of the picture at the top instead of its edge.
  expect(listProps(screen).anchoredEndSpace.anchorMaxSize).toBeUndefined();
});

test('a new chat getting its id mid-turn leaves the anchor alone', async () => {
  openConversation(undefined);
  const screen = await render(
    <ChatScreen
      conversationId={undefined}
      messages={[]}
      onConversationCreated={jest.fn()}
    />,
  );

  await send(screen, 'hi');
  expect(listProps(screen).anchoredEndSpace).toEqual(
    expect.objectContaining({ anchorIndex: 0 }),
  );
  mockScrollToIndex.mockClear();
  mockScrollToOffset.mockClear();
  mockListScrollToEnd.mockClear();
  mockClearCaches.mockClear();

  // The send created the conversation, so its id reaches this screen a beat
  // later — while the answer is still streaming in. Reading that as a switch
  // drops the anchor and throws away the measured row heights underneath a
  // live turn, and the conversation visibly falls and jumps back.
  await screen.rerender(
    <ChatScreen
      conversationId={42}
      messages={[]}
      onConversationCreated={jest.fn()}
    />,
  );

  expect(listProps(screen).anchoredEndSpace).toEqual(
    expect.objectContaining({ anchorIndex: 0 }),
  );
  expect(mockClearCaches).not.toHaveBeenCalled();
  expect(mockScrollToOffset).not.toHaveBeenCalled();
  expect(mockListScrollToEnd).not.toHaveBeenCalled();
  expect(mockScrollToIndex).not.toHaveBeenCalled();
});

test('switching conversation drops the anchor and jumps to the latest message', async () => {
  const screen = await render(
    <ChatScreen
      conversationId={7}
      messages={[]}
      onConversationCreated={jest.fn()}
    />,
  );

  await send(screen, 'hi');
  expect(listProps(screen).anchoredEndSpace).toBeDefined();

  await screen.rerender(
    <ChatScreen
      conversationId={9}
      messages={[{ role: 'user', content: 'another chat' }]}
      onConversationCreated={jest.fn()}
    />,
  );

  // Another conversation's history has no turn in flight to anchor, and it
  // opens on its last message rather than wherever the anchor had parked.
  // scrollToEnd, not a far offset: the rows aren't measured yet, and an offset
  // stops at the list's estimated height, short of the end.
  expect(listProps(screen).anchoredEndSpace).toBeUndefined();
  expect(mockListScrollToEnd).toHaveBeenCalledWith({ animated: false });
  // Rows are keyed by index, so the outgoing conversation's measured heights
  // would otherwise be reused for the incoming one's rows.
  expect(mockClearCaches).toHaveBeenCalledWith({ mode: 'sizes' });
});

test('reloading the shown conversation resets the list layout', async () => {
  const screen = await render(
    <ChatScreen
      conversationId={7}
      messages={[]}
      onConversationCreated={jest.fn()}
    />,
  );

  await send(screen, 'hi');
  expect(listProps(screen).anchoredEndSpace).toBeDefined();
  mockListScrollToEnd.mockClear();
  mockClearCaches.mockClear();

  // An assistant setting changed while Customize covered the chat: the
  // navigator rebuilt the chat and handed back the same conversation from the
  // database, every row re-keyed. Keeping the old sizes and anchor stacks the
  // rows on top of each other.
  await screen.rerender(
    <ChatScreen
      conversationId={7}
      messages={[
        { uid: 'row:1', role: 'user', content: 'hi' },
        { uid: 'row:2', role: 'assistant', content: 'hello' },
      ]}
      onConversationCreated={jest.fn()}
    />,
  );

  expect(listProps(screen).anchoredEndSpace).toBeUndefined();
  expect(mockClearCaches).toHaveBeenCalledWith({ mode: 'sizes' });
  expect(mockListScrollToEnd).toHaveBeenCalledWith({ animated: false });
});

// --- Scroll-to-bottom chevron ----------------------------------------------

const chevron = (screen: Screen) =>
  screen.queryByLabelText('components.scrollToBottomButton.label');

test('offers the chevron only while the end of the conversation is out of view', async () => {
  const screen = await render(
    <ChatScreen
      conversationId={7}
      messages={[]}
      onConversationCreated={jest.fn()}
    />,
  );

  await send(screen, 'hi');

  // Sitting at the end: nothing to scroll down to.
  expect(chevron(screen)).toBeNull();

  await act(() => mockListState.emitIsAtEnd(false));
  expect(chevron(screen)).toBeTruthy();

  await act(() => mockListState.emitIsAtEnd(true));
  expect(chevron(screen)).toBeNull();
});

test('the chevron does not flash while the list is still settling', async () => {
  openConversation(undefined);
  const screen = await render(
    <ChatScreen
      conversationId={undefined}
      messages={[]}
      onConversationCreated={jest.fn()}
    />,
  );

  // The list mounts with the first message and reports "not at the end" until
  // it has laid out and run its scroll. Believing a reading taken right then
  // flashes the chevron over the first message of every new conversation, so
  // only the signal itself is trusted.
  mockListState.isAtEnd = false;
  await send(screen, 'hi');

  expect(chevron(screen)).toBeNull();
});

// Lays out two rows whose newest one ends `lastRowEnd` px into the content,
// in a viewport of 780 px.
const layOutRows = (lastRowEnd: number) => {
  mockListState.data = [{}, {}];
  mockListState.scrollLength = 780;
  mockListState.rows = [
    { top: 0, size: 60 },
    { top: 60, size: lastRowEnd - 60 },
  ];
};

test('the chevron waits for the answer to reach the bottom of the screen', async () => {
  const screen = await render(
    <ChatScreen
      conversationId={7}
      messages={[]}
      onConversationCreated={jest.fn()}
    />,
  );

  await send(screen, 'hi');

  // The blank space parked under the sent message runs past the screen (a
  // long message, or on Android an end inset reported a few frames late), so
  // the list says "not at the end" while every word is still on screen.
  layOutRows(400);
  await act(() => mockListState.emitIsAtEnd(false));
  expect(chevron(screen)).toBeNull();

  // The answer grows past the bottom of the screen: now there is something to
  // scroll down to.
  layOutRows(900);
  await act(() => mockListState.emitTotalSize(900));
  expect(chevron(screen)).toBeTruthy();
});

test('scrolling the newest message out of view offers the chevron', async () => {
  const screen = await render(
    <ChatScreen
      conversationId={7}
      messages={[]}
      onConversationCreated={jest.fn()}
    />,
  );

  await send(screen, 'hi');

  layOutRows(900);
  mockListState.scroll = 120;
  await act(() => mockListState.emitIsAtEnd(false));
  expect(chevron(screen)).toBeNull();

  // The list's own signal already said "not at the end"; it is the scroll
  // that moves the newest message off the bottom.
  mockListState.scroll = 0;
  await act(() =>
    screen.container
      .queryAll(node => node.type === 'RCTScrollView')[0]
      .props.onScroll(),
  );
  expect(chevron(screen)).toBeTruthy();
});

test('the chevron is never offered on an empty conversation', async () => {
  const screen = await render(
    <ChatScreen
      conversationId={undefined}
      messages={[]}
      onConversationCreated={jest.fn()}
    />,
  );

  await act(() => mockListState.emitIsAtEnd(false));
  expect(chevron(screen)).toBeNull();
});

test('follows the answer only while the reader has asked it to', async () => {
  // A stream the test advances one token at a time, so the list can be poked
  // between them.
  const gates = ['one', ' two', ' three'].map(token => {
    let release = () => {};
    const arrived = new Promise<void>(resolve => {
      release = resolve;
    });
    return { token, arrived, release };
  });
  mockChat.ask.mockImplementation(async function* () {
    for (const gate of gates) {
      await gate.arrived;
      yield gate.token;
    }
  });
  const nextToken = async (index: number) => {
    await act(async () => {
      gates[index].release();
    });
  };

  const screen = await render(
    <ChatScreen
      conversationId={7}
      messages={[]}
      onConversationCreated={jest.fn()}
    />,
  );

  const bar = inputBar(screen);
  await act(() => bar.props.onChangeText('hi'));
  let turn: Promise<void> | undefined;
  await act(async () => {
    turn = inputBar(screen).props.onSend();
  });

  // Nothing follows on its own: the sent message stays anchored where the
  // reader can read it, however much answer arrives underneath. (The mount's
  // own jump to the latest message already happened, hence the clear.)
  mockScrollToOffset.mockClear();
  await nextToken(0);
  expect(mockScrollToOffset).not.toHaveBeenCalled();
  expect(listProps(screen).anchoredEndSpace).toBeDefined();

  // They ask for the bottom. That lets the anchor go — while it holds, blank
  // space is reserved below the answer and the end of the list is the end of
  // that space rather than the newest token.
  await act(() => mockListState.emitIsAtEnd(false));
  await fireEvent.press(chevron(screen)!);
  expect(listProps(screen).anchoredEndSpace).toBeUndefined();

  // From here each token walks the tail along, animated, rather than the list
  // snapping once enough of the answer has piled up.
  // Not animated: an animated scroll per token never catches the text, and the
  // backlog unwinds in a rush the moment generation stops.
  await nextToken(1);
  expect(mockScrollToOffset).toHaveBeenCalledWith(
    expect.objectContaining({ animated: false }),
  );

  // While following there is nothing to offer: the reader is being held at the
  // bottom, and the end drifts out of view for a frame on every token.
  await act(() => mockListState.emitIsAtEnd(false));
  expect(chevron(screen)).toBeNull();

  // Touching the conversation hands scrolling back to them, and the tokens
  // that follow leave it where they put it.
  await act(() =>
    screen.container
      .queryAll(node => node.type === 'RCTScrollView')[0]
      .props.onScrollBeginDrag(),
  );
  await act(() => mockListState.emitIsAtEnd(false));
  expect(chevron(screen)).toBeTruthy();

  mockScrollToOffset.mockClear();
  await act(async () => {
    gates[2].release();
    await turn;
  });
  expect(mockScrollToOffset).not.toHaveBeenCalled();
});

test('pressing the chevron scrolls the conversation to its end', async () => {
  const screen = await render(
    <ChatScreen
      conversationId={7}
      messages={[]}
      onConversationCreated={jest.fn()}
    />,
  );

  await send(screen, 'hi');
  await act(() => mockListState.emitIsAtEnd(false));

  await fireEvent.press(chevron(screen)!);

  // Animated, and aimed at an offset past the bottom rather than at "the end":
  // the list works the end out from the last row's measured size, which trails
  // the text while an answer is being written.
  expect(mockScrollToOffset).toHaveBeenCalledWith(
    expect.objectContaining({ animated: true }),
  );
  // The reader is at the bottom now, so there is nothing left to offer them.
  expect(chevron(screen)).toBeNull();
});

test('a turn that grows after its last token keeps its end in view', async () => {
  const screen = await render(
    <ChatScreen
      conversationId={7}
      messages={[]}
      onConversationCreated={jest.fn()}
    />,
  );

  await send(screen, 'hi');
  await act(() => mockListState.emitIsAtEnd(false));
  await fireEvent.press(chevron(screen)!);

  // The finished answer is taller than the last token left it: the footer row
  // under it — copy, speak, the metrics — arrives with the end of the turn, and
  // the list only learns its height when it measures the row. Aiming at the end
  // again from the render that added it lands short, so the list's own report of
  // what it measured is what puts the reader back at the bottom.
  mockScrollToOffset.mockClear();
  await act(() => mockListState.emitTotalSize(1200));

  expect(mockScrollToOffset).toHaveBeenCalledWith(
    expect.objectContaining({ animated: false }),
  );
});

test('content measured after the reader has taken over leaves them where they are', async () => {
  const screen = await render(
    <ChatScreen
      conversationId={7}
      messages={[]}
      onConversationCreated={jest.fn()}
    />,
  );

  await send(screen, 'hi');
  await act(() => mockListState.emitIsAtEnd(false));
  await fireEvent.press(chevron(screen)!);
  await act(() =>
    screen.container
      .queryAll(node => node.type === 'RCTScrollView')[0]
      .props.onScrollBeginDrag(),
  );

  mockScrollToOffset.mockClear();
  await act(() => mockListState.emitTotalSize(1200));

  expect(mockScrollToOffset).not.toHaveBeenCalled();
});

test('stopping mid-thinking keeps the block open for a template-opened model', async () => {
  // The model only ever emits the closing tag, so the opener is written into
  // the stream. Stopping before it closes must not strip that opener, or the
  // reasoning reloads as the answer itself.
  mockChatThinkOpen = implicitThinkOpen(
    { family: 'NeoHorse 1', parameterCountBillions: 4 } as Model,
    true,
  );

  const screen = await render(
    <ChatScreen
      conversationId={7}
      messages={[]}
      onConversationCreated={jest.fn()}
    />,
  );
  mockChat.ask.mockImplementation(() =>
    (async function* () {
      yield 'I was working out that';
      inputBar(screen).props.onStop();
    })(),
  );

  return send(screen, 'hi').then(() => {
    const assistant = mockInsertMessage.mock.calls
      .map(([message]) => message)
      .find(message => message.role === 'assistant');

    expect(assistant.content).toBe('<think>I was working out that');
  });
});

test('switching thinking off applies to the next turn without a reload', async () => {
  mockChatThinkOpen = implicitThinkOpen(
    { family: 'NeoHorse 1', parameterCountBillions: 4 } as Model,
    true,
  );
  mockAppState.assistantConfig = { thinking: false };

  const screen = await render(
    <ChatScreen
      conversationId={7}
      messages={[]}
      onConversationCreated={jest.fn()}
    />,
  );

  expect(inputBar(screen).props.canThink).toBe(true);
  expect(inputBar(screen).props.thinkingEnabled).toBe(false);

  await send(screen, 'hi');

  expect(mockChat.setTemplateVariable).toHaveBeenCalledWith(
    'enable_thinking',
    false,
  );
  expect(mockChat.setTemplateVariable.mock.invocationCallOrder[0]).toBeLessThan(
    mockChat.ask.mock.invocationCallOrder[0]!,
  );
  expect(mockSlots.chat.dispose).not.toHaveBeenCalled();

  // No opener written back: with thinking off the template prefills none.
  const assistant = mockInsertMessage.mock.calls
    .map(([message]) => message)
    .find(message => message.role === 'assistant');
  expect(assistant.content).toBe('Hello world');
});

test('thinking on sets enable_thinking before asking', async () => {
  const screen = await render(
    <ChatScreen
      conversationId={7}
      messages={[]}
      onConversationCreated={jest.fn()}
    />,
  );

  expect(inputBar(screen).props.thinkingEnabled).toBe(true);

  await send(screen, 'hi');

  expect(mockChat.setTemplateVariable).toHaveBeenCalledWith(
    'enable_thinking',
    true,
  );
});

test('a turn without web search offers the tools', async () => {
  mockChat.setToolsEnabled.mockClear();
  const screen = await render(
    <ChatScreen
      conversationId={7}
      messages={[]}
      onConversationCreated={jest.fn()}
    />,
  );

  await send(screen, 'hi');

  expect(mockChat.setToolsEnabled).toHaveBeenLastCalledWith(true);
});

test('the thinking switch flips the saved preference', async () => {
  const screen = await render(
    <ChatScreen
      conversationId={7}
      messages={[]}
      onConversationCreated={jest.fn()}
    />,
  );

  await act(() => inputBar(screen).props.onToggleThinking());

  expect(setAppState).toHaveBeenCalledWith({
    assistantConfig: { thinking: false },
  });
});

test('a model that cannot reason greys out the switch and never thinks', async () => {
  mockChatCanThink = false;

  const screen = await render(
    <ChatScreen
      conversationId={7}
      messages={[]}
      onConversationCreated={jest.fn()}
    />,
  );

  expect(inputBar(screen).props.canThink).toBe(false);

  await send(screen, 'hi');

  expect(mockChat.setTemplateVariable).toHaveBeenCalledWith(
    'enable_thinking',
    false,
  );
});

test('a conversation restored while the model loaded is adopted for the next send', async () => {
  openConversation(5);
  // The chat root mounts the screen with no conversation while the model
  // loads, then hands it the one restored from the last launch.
  const screen = await render(
    <ChatScreen
      conversationId={undefined}
      messages={[]}
      onConversationCreated={jest.fn()}
      disabled
    />,
  );

  await screen.rerender(
    <ChatScreen
      conversationId={5}
      messages={[{ role: 'user', content: 'earlier' }]}
      onConversationCreated={jest.fn()}
    />,
  );

  await send(screen, 'hi');

  expect(mockInsertConversation).not.toHaveBeenCalled();
  expect(mockInsertMessage).toHaveBeenCalledWith(
    expect.objectContaining({ conversationId: 5, role: 'user' }),
  );
});

test('a failure creating the conversation settles the screen', async () => {
  openConversation(undefined);
  mockInsertConversation.mockRejectedValue(new Error('disk I/O error'));
  const screen = await render(
    <ChatScreen
      conversationId={undefined}
      messages={[]}
      onConversationCreated={jest.fn()}
    />,
  );

  await send(screen, 'hi');

  // Not left streaming with nothing behind it: the optimistic turn is gone,
  // the text is back in the composer, and the next send goes through.
  expect(inputBar(screen).props.isStreaming).toBe(false);
  expect(inputBar(screen).props.value).toBe('hi');
  expect(screen.queryByText('hi')).toBeNull();

  mockInsertConversation.mockResolvedValue(42);
  await send(screen, 'again');
  expect(mockInsertConversation).toHaveBeenCalledTimes(2);
});

describe('sending while another conversation opens', () => {
  // New chat (a drawer pick, a delete) moves the conversation in use at once,
  // but the screen keeps the one being left until ChatRoot has loaded the next
  // history — seconds, when a background digest has to settle first. A send
  // in between used to be filed under the old conversation, then answered
  // unseen on the chat the load was resetting.
  const earlier: DisplayMessage[] = [
    { uid: 'row:1', role: 'user', content: 'earlier' },
  ];

  test('is refused before the switch reaches the screen, keeping the draft', async () => {
    mockChatPipeline = ModelPipeline.imageTextToText;
    const screen = await render(
      <ChatScreen
        conversationId={7}
        messages={earlier}
        onConversationCreated={jest.fn()}
      />,
    );
    await act(async () => {
      await inputBar(screen).props.onAttachImage();
    });

    // The store has moved on; its subscribers (ChatRoot) haven't heard yet.
    openConversation(undefined);
    await send(screen, 'hello');

    expect(mockInsertConversation).not.toHaveBeenCalled();
    expect(mockInsertMessage).not.toHaveBeenCalled();
    expect(mockChat.ask).not.toHaveBeenCalled();
    expect(screen.queryByText('hello')).toBeNull();
    expect(inputBar(screen).props.isStreaming).toBe(false);
    expect(inputBar(screen).props.value).toBe('hello');
    expect(inputBar(screen).props.imageSource).toBeDefined();
  });

  test('is refused while the next history loads, then goes to the new chat', async () => {
    const screen = await render(
      <ChatScreen
        conversationId={7}
        messages={earlier}
        onConversationCreated={openConversation}
      />,
    );

    openConversation(undefined);
    await screen.rerender(
      <ChatScreen
        conversationId={7}
        messages={earlier}
        historyPending
        onConversationCreated={openConversation}
      />,
    );

    expect(inputBar(screen).props.sendDisabled).toBe(true);
    await send(screen, 'hello');

    expect(mockInsertConversation).not.toHaveBeenCalled();
    expect(mockInsertMessage).not.toHaveBeenCalled();
    expect(mockChat.ask).not.toHaveBeenCalled();
    expect(inputBar(screen).props.value).toBe('hello');

    // The new chat is loaded: the draft is still there, and goes into it.
    await screen.rerender(
      <ChatScreen
        conversationId={undefined}
        messages={[]}
        onConversationCreated={openConversation}
      />,
    );

    expect(inputBar(screen).props.sendDisabled).toBe(false);
    expect(inputBar(screen).props.value).toBe('hello');
    await act(async () => {
      await inputBar(screen).props.onSend();
    });

    expect(mockInsertConversation).toHaveBeenCalledWith({
      title: 'hello',
      modelId: 0,
    });
    expect(mockInsertMessage).toHaveBeenNthCalledWith(1, {
      conversationId: 42,
      role: 'user',
      content: 'hello',
      documentsPath: [],
    });
  });
});

test('keeps the screen awake while an answer streams, and lets it sleep after', async () => {
  const activate = activateKeepAwakeAsync as jest.Mock;
  const deactivate = deactivateKeepAwake as jest.Mock;
  activate.mockClear();
  deactivate.mockClear();
  let releaseAnswer: () => void = () => {};
  const answerGate = new Promise<void>(resolve => {
    releaseAnswer = resolve;
  });
  mockChat.ask.mockImplementation(async function* () {
    await answerGate;
    yield 'Hello';
  });
  const screen = await render(
    <ChatScreen
      conversationId={7}
      messages={[]}
      onConversationCreated={jest.fn()}
    />,
  );

  await act(() => inputBar(screen).props.onChangeText('Hi'));
  let sending: Promise<void> = Promise.resolve();
  await act(async () => {
    sending = inputBar(screen).props.onSend();
  });

  expect(activate).toHaveBeenCalledTimes(1);
  expect(deactivate).not.toHaveBeenCalled();

  await act(async () => {
    releaseAnswer();
    await sending;
  });

  expect(deactivate).toHaveBeenCalledWith(activate.mock.calls[0][0]);
});

describe('web search', () => {
  const sources = [
    {
      name: 'Paris weather',
      url: 'https://weather.example/paris',
      used: true,
      read: true,
    },
  ];
  const snapshot = {
    history: [
      { role: 'user', content: 'Hi' },
      { role: 'assistant', content: 'Hello' },
    ],
    systemPrompt: 'You are helpful.',
    templateVariables: { enable_thinking: true },
  };

  beforeEach(() => {
    mockWebSearchEnabled = true;
  });

  test('sends the grounded prompt, persists the sources and restores the plain question', async () => {
    mockPrepareWebSearchTurn.mockResolvedValue({
      prompt: 'SOURCES… weather in Paris?',
      sources,
      snapshot,
      chatWasBorrowed: false,
    });
    const screen = await render(
      <ChatScreen
        conversationId={7}
        messages={[]}
        onConversationCreated={jest.fn()}
      />,
    );

    await send(screen, 'weather in Paris?');

    expect(mockPrepareWebSearchTurn).toHaveBeenCalledWith(
      expect.objectContaining({
        chat: mockChat,
        question: 'weather in Paris?',
        signal: expect.any(Object),
      }),
    );
    expect(mockChat.ask).toHaveBeenCalledWith('SOURCES… weather in Paris?');
    expect(mockChat.complete).not.toHaveBeenCalled();
    expect(mockInsertMessage).toHaveBeenLastCalledWith(
      expect.objectContaining({
        role: 'assistant',
        content: 'Hello world',
        webSources: sources,
      }),
    );
    expect(mockRestoreWebSearchTurn).toHaveBeenCalledWith(
      mockChat,
      'SOURCES… weather in Paris?',
      'weather in Paris?',
      undefined,
    );
  });

  test('withholds the tools for the whole turn, search included', async () => {
    mockChat.setToolsEnabled.mockClear();
    mockPrepareWebSearchTurn.mockResolvedValue({
      prompt: 'SOURCES… weather in Paris?',
      sources,
      snapshot,
      chatWasBorrowed: false,
    });
    const screen = await render(
      <ChatScreen
        conversationId={7}
        messages={[]}
        onConversationCreated={jest.fn()}
      />,
    );

    await send(screen, 'weather in Paris?');

    expect(mockChat.setToolsEnabled).toHaveBeenCalledTimes(1);
    expect(mockChat.setToolsEnabled).toHaveBeenCalledWith(false);
    expect(mockChat.setToolsEnabled.mock.invocationCallOrder[0]).toBeLessThan(
      mockPrepareWebSearchTurn.mock.invocationCallOrder[0]!,
    );
  });

  test('a chat released mid-search asks nothing and notes the stop', async () => {
    mockPrepareWebSearchTurn.mockImplementation(async () => {
      mockChatRef.current = undefined;
      return {
        prompt: 'SOURCES… weather in Paris?',
        sources,
        snapshot,
        chatWasBorrowed: false,
      };
    });
    const screen = await render(
      <ChatScreen
        conversationId={7}
        messages={[]}
        onConversationCreated={jest.fn()}
      />,
    );

    await send(screen, 'weather in Paris?');

    expect(mockChat.ask).not.toHaveBeenCalled();
    expect(mockRestoreWebSearchTurn).not.toHaveBeenCalled();
    const written = mockInsertMessage.mock.calls.map(([m]) => [
      m.role,
      m.content,
    ]);
    expect(written).toEqual([
      ['user', 'weather in Paris?'],
      ['system', 'screens.chat.generation.stopped'],
    ]);
    expect(inputBar(screen).props.isStreaming).toBe(false);
  });

  test('opening another conversation mid-search abandons the turn without touching the history', async () => {
    const listeners: ((next: { conversationIdInUse?: number }) => void)[] = [];
    (subscribeAppState as jest.Mock).mockImplementation(listener => {
      listeners.push(listener);
      return () => undefined;
    });
    let searchSignal: AbortSignal | undefined;
    mockPrepareWebSearchTurn.mockImplementation(async ({ signal }) => {
      searchSignal = signal;
      listeners.forEach(listener => listener({ conversationIdInUse: 99 }));
      return {
        prompt: 'SOURCES… weather in Paris?',
        sources,
        snapshot,
        chatWasBorrowed: true,
      };
    });
    const screen = await render(
      <ChatScreen
        conversationId={7}
        messages={[]}
        onConversationCreated={jest.fn()}
      />,
    );

    await send(screen, 'weather in Paris?');

    expect(searchSignal?.aborted).toBe(true);
    expect(mockChat.ask).not.toHaveBeenCalled();
    expect(mockChat.complete).not.toHaveBeenCalled();
    expect(mockChat.setChatHistory).not.toHaveBeenCalled();
    expect(mockRestoreChatForTurn).toHaveBeenCalledWith(mockChat, snapshot);
    expect(mockRestoreWebSearchTurn).not.toHaveBeenCalled();
    expect(mockInsertMessage).toHaveBeenCalledTimes(1);
    expect(inputBar(screen).props.isStreaming).toBe(false);

    (subscribeAppState as jest.Mock).mockImplementation(() => () => {});
  });

  test('a screen unmounted mid-search stops the turn instead of answering', async () => {
    let finishSearch: (turn: unknown) => void = () => undefined;
    mockPrepareWebSearchTurn.mockImplementation(
      () =>
        new Promise(resolve => {
          finishSearch = resolve;
        }),
    );
    const screen = await render(
      <ChatScreen
        conversationId={7}
        messages={[]}
        onConversationCreated={jest.fn()}
      />,
    );

    await act(() => inputBar(screen).props.onChangeText('weather in Paris?'));
    let sending: Promise<void> = Promise.resolve();
    await act(async () => {
      sending = inputBar(screen).props.onSend();
    });
    await act(async () => screen.unmount());
    finishSearch({
      prompt: 'weather in Paris?',
      sources: [],
      snapshot,
      chatWasBorrowed: false,
    });
    await act(async () => {
      await sending;
    });

    expect(mockChat.ask).not.toHaveBeenCalled();
    expect(mockChat.complete).not.toHaveBeenCalled();
  });

  describe('conversation digest', () => {
    const mockUpdateDigest = updateConversationDigestInBackground as jest.Mock;
    const mockGetDigest = getConversationDigest as jest.Mock;
    const mockSetDigest = setConversationDigest as jest.Mock;

    beforeEach(() => {
      mockUpdateDigest.mockClear();
      mockSetDigest.mockClear();
      mockGetDigest.mockReset().mockResolvedValue('moka pot coffee');
      mockPrepareWebSearchTurn.mockResolvedValue({
        prompt: 'SOURCES… how much?',
        sources,
        snapshot,
        chatWasBorrowed: false,
      });
    });

    test('hands the stored digest to the search and updates it after the answer', async () => {
      const screen = await render(
        <ChatScreen
          conversationId={7}
          messages={[]}
          onConversationCreated={jest.fn()}
        />,
      );

      await send(screen, 'and how much does a decent one cost?');

      expect(mockGetDigest).toHaveBeenCalledWith(7);
      expect(mockPrepareWebSearchTurn).toHaveBeenCalledWith(
        expect.objectContaining({ digest: 'moka pot coffee' }),
      );
      expect(mockUpdateDigest).toHaveBeenCalledWith(
        expect.objectContaining({
          chat: mockChat,
          previousDigest: 'moka pot coffee',
          question: 'and how much does a decent one cost?',
          answer: 'Hello world',
        }),
      );

      const { onDigest } = mockUpdateDigest.mock.calls[0][0];
      await onDigest('moka pot prices');
      expect(mockSetDigest).toHaveBeenCalledWith(7, 'moka pot prices');
    });

    test('a chat without web search still keeps its digest up to date', async () => {
      mockWebSearchEnabled = false;
      const screen = await render(
        <ChatScreen
          conversationId={7}
          messages={[]}
          onConversationCreated={jest.fn()}
        />,
      );

      await send(screen, 'tell me about moka pots');

      expect(mockPrepareWebSearchTurn).not.toHaveBeenCalled();
      expect(mockUpdateDigest).toHaveBeenCalledWith(
        expect.objectContaining({
          previousDigest: 'moka pot coffee',
          question: 'tell me about moka pots',
          answer: 'Hello world',
        }),
      );
    });

    test('a turn stopped mid-answer leaves the digest alone', async () => {
      mockWebSearchEnabled = false;
      const screen = await render(
        <ChatScreen
          conversationId={7}
          messages={[]}
          onConversationCreated={jest.fn()}
        />,
      );

      mockChat.ask.mockImplementation(() =>
        (async function* () {
          yield 'partial';
          inputBar(screen).props.onStop();
        })(),
      );

      await send(screen, 'tell me about moka pots');

      expect(mockUpdateDigest).not.toHaveBeenCalled();
    });
  });

  test('persists how long the search took and times the answer from after it', async () => {
    const realNow = Date.now.bind(Date);
    let searchClock = 0;
    const now = jest
      .spyOn(Date, 'now')
      .mockImplementation(() => realNow() + searchClock);
    mockPrepareWebSearchTurn.mockImplementation(async () => {
      searchClock += 4200;
      return {
        prompt: 'SOURCES… weather in Paris?',
        sources,
        snapshot,
        chatWasBorrowed: false,
        searchMs: 4200,
      };
    });
    const screen = await render(
      <ChatScreen
        conversationId={7}
        messages={[]}
        onConversationCreated={jest.fn()}
      />,
    );

    await send(screen, 'weather in Paris?');

    const assistant = mockInsertMessage.mock.calls.at(-1)![0];
    expect(assistant).toEqual(
      expect.objectContaining({ role: 'assistant', webSearchMs: 4200 }),
    );
    expect(assistant.timeToFirstToken).toBeLessThan(4200);
    now.mockRestore();
  });

  test('replays the turn over the snapshot when the planner borrowed the chat', async () => {
    mockPrepareWebSearchTurn.mockResolvedValue({
      prompt: 'SOURCES… weather in Paris?',
      sources,
      snapshot,
      chatWasBorrowed: true,
    });
    const screen = await render(
      <ChatScreen
        conversationId={7}
        messages={[]}
        onConversationCreated={jest.fn()}
      />,
    );

    await send(screen, 'weather in Paris?');

    expect(mockRestoreChatForTurn).toHaveBeenCalledWith(mockChat, snapshot);
    expect(mockChat.ask).not.toHaveBeenCalled();
    expect(mockChat.complete).toHaveBeenCalledWith(
      [
        ...snapshot.history,
        { role: 'user', content: 'SOURCES… weather in Paris?' },
      ],
      { templateVariables: snapshot.templateVariables },
    );
  });

  test('a search that found nothing still answers, with the bare question', async () => {
    mockPrepareWebSearchTurn.mockResolvedValue(undefined);
    const screen = await render(
      <ChatScreen
        conversationId={7}
        messages={[]}
        onConversationCreated={jest.fn()}
      />,
    );

    await send(screen, 'weather in Paris?');

    expect(mockChat.ask).toHaveBeenCalledWith('weather in Paris?');
    expect(mockRestoreWebSearchTurn).not.toHaveBeenCalled();
  });

  test('stopping during the search answers nothing and records the stop', async () => {
    let finishSearch: (turn: unknown) => void = () => {};
    mockPrepareWebSearchTurn.mockImplementation(
      () =>
        new Promise(resolve => {
          finishSearch = resolve;
        }),
    );
    const screen = await render(
      <ChatScreen
        conversationId={7}
        messages={[]}
        onConversationCreated={jest.fn()}
      />,
    );

    await act(() => inputBar(screen).props.onChangeText('weather in Paris?'));
    let sending: Promise<void> = Promise.resolve();
    await act(async () => {
      sending = inputBar(screen).props.onSend();
    });
    await act(async () => {
      inputBar(screen).props.onStop();
    });
    const signal = mockPrepareWebSearchTurn.mock.calls[0][0].signal;
    expect(signal.aborted).toBe(true);

    await act(async () => {
      finishSearch({
        prompt: 'weather in Paris?',
        sources: [],
        snapshot,
        chatWasBorrowed: false,
      });
      await sending;
    });

    expect(mockChat.ask).not.toHaveBeenCalled();
    expect(mockInsertMessage).toHaveBeenLastCalledWith(
      expect.objectContaining({
        role: 'system',
        content: 'screens.chat.generation.stopped',
      }),
    );
  });

  describe('answer re-check', () => {
    const question = 'How much does a day pass in Zermatt cost?';
    const prompt = `SOURCES… ${question}`;
    const grounding = {
      context:
        '\n --- Source 1: Zermatt ski passes 2026 --- \n ' +
        'Adult day pass 150.00 EUR, two-day pass 285.00 EUR. \n' +
        ' --- End of Source 1 ---',
      intentKind: 'price',
    };
    const draft = 'The sources contain no information about the price.';
    const tokens = (...parts: string[]) =>
      async function* () {
        yield* parts;
      };

    beforeEach(() => {
      mockPrepareWebSearchTurn.mockResolvedValue({
        prompt,
        sources,
        snapshot,
        chatWasBorrowed: false,
        grounding,
      });
      mockChat.ask.mockImplementation(tokens(draft));
      mockChat.setChatHistory.mockClear();
      mockChat.setTemplateVariable.mockClear();
    });

    const isRefining = (screen: Screen) =>
      screen.container.queryAll(
        node =>
          node.type === 'ShimmerText' &&
          node.props.text === 'components.messageListItem.refining',
      ).length > 0;

    const renderChat = () =>
      render(
        <ChatScreen
          conversationId={7}
          messages={[]}
          onConversationCreated={jest.fn()}
        />,
      );

    test('keeps the draft on screen while refining, then persists the accepted retry', async () => {
      let releaseRetry: () => void = () => {};
      const retryGate = new Promise<void>(resolve => {
        releaseRetry = resolve;
      });
      mockChat.complete.mockImplementation(async function* () {
        await retryGate;
        yield 'An adult day pass costs ';
        yield '150.00 EUR.';
      });
      const screen = await renderChat();

      await act(() => inputBar(screen).props.onChangeText(question));
      let sending: Promise<void> = Promise.resolve();
      await act(async () => {
        sending = inputBar(screen).props.onSend();
      });

      expect(isRefining(screen)).toBe(true);
      expect(mockChat.complete).toHaveBeenCalledWith(
        [{ role: 'user', content: expect.stringContaining('"Adult day pass') }],
        { templateVariables: { enable_thinking: false } },
      );

      await act(async () => {
        releaseRetry();
        await sending;
      });

      expect(isRefining(screen)).toBe(false);
      expect(mockInsertMessage).toHaveBeenLastCalledWith(
        expect.objectContaining({
          role: 'assistant',
          content: 'An adult day pass costs 150.00 EUR.',
          webSources: sources,
        }),
      );
      expect(mockChat.setChatHistory).toHaveBeenCalledWith([]);
      expect(mockChat.setTemplateVariable).toHaveBeenCalledWith(
        'enable_thinking',
        true,
      );
      expect(mockRestoreWebSearchTurn).toHaveBeenCalledWith(
        mockChat,
        prompt,
        question,
        'An adult day pass costs 150.00 EUR.',
      );
    });

    test('opening another conversation mid-re-check leaves the newly loaded history alone', async () => {
      const listeners: ((next: { conversationIdInUse?: number }) => void)[] =
        [];
      (subscribeAppState as jest.Mock).mockImplementation(listener => {
        listeners.push(listener);
        return () => undefined;
      });
      mockChat.complete.mockImplementation(async function* () {
        yield 'An adult day pass ';
        listeners.forEach(listener => listener({ conversationIdInUse: 99 }));
        yield 'costs 150.00 EUR.';
      });
      const screen = await renderChat();

      await send(screen, question);

      expect(mockChat.complete).toHaveBeenCalled();
      expect(mockChat.setChatHistory).not.toHaveBeenCalled();
      expect(mockChat.setTemplateVariable).toHaveBeenCalledWith(
        'enable_thinking',
        true,
      );
      expect(mockRestoreWebSearchTurn).not.toHaveBeenCalled();
      expect(mockInsertMessage).toHaveBeenLastCalledWith(
        expect.objectContaining({ role: 'assistant', content: draft }),
      );

      (subscribeAppState as jest.Mock).mockImplementation(() => () => {});
    });

    test('keeps the first answer when the retry is still broken', async () => {
      mockChat.complete.mockImplementation(
        tokens('The sources do not state a price.'),
      );
      const screen = await renderChat();

      await send(screen, question);

      expect(mockChat.complete).toHaveBeenCalledTimes(1);
      expect(mockInsertMessage).toHaveBeenLastCalledWith(
        expect.objectContaining({ role: 'assistant', content: draft }),
      );
      expect(mockRestoreWebSearchTurn).toHaveBeenCalledWith(
        mockChat,
        prompt,
        question,
        undefined,
      );
    });

    test('stopping during the re-check keeps the first answer and records no stop', async () => {
      let releaseRetry: () => void = () => {};
      const retryGate = new Promise<void>(resolve => {
        releaseRetry = resolve;
      });
      mockChat.complete.mockImplementation(async function* () {
        await retryGate;
        yield 'An adult day pass costs 150.00 EUR.';
      });
      const screen = await renderChat();

      await act(() => inputBar(screen).props.onChangeText(question));
      let sending: Promise<void> = Promise.resolve();
      await act(async () => {
        sending = inputBar(screen).props.onSend();
      });
      await act(async () => {
        inputBar(screen).props.onStop();
        releaseRetry();
        await sending;
      });

      expect(mockInsertMessage).toHaveBeenLastCalledWith(
        expect.objectContaining({ role: 'assistant', content: draft }),
      );
    });

    test('a chat released during the re-check keeps the first answer', async () => {
      mockChat.complete.mockImplementation(async function* () {
        yield 'An adult day pass ';
        mockChatRef.current = undefined;
        yield 'costs 150.00 EUR.';
      });
      const screen = await renderChat();

      await send(screen, question);

      // The draft was whole and on screen: it is the answer, with no stop note.
      const written = mockInsertMessage.mock.calls.map(([m]) => [
        m.role,
        m.content,
      ]);
      expect(written).toEqual([
        ['user', question],
        ['assistant', draft],
      ]);
      expect(isRefining(screen)).toBe(false);
      expect(mockRestoreWebSearchTurn).not.toHaveBeenCalled();
    });

    test('a grounded answer is not re-checked', async () => {
      mockChat.ask.mockImplementation(tokens('A day pass costs 150.00 EUR.'));
      const screen = await renderChat();

      await send(screen, question);

      expect(mockChat.complete).not.toHaveBeenCalled();
      expect(mockInsertMessage).toHaveBeenLastCalledWith(
        expect.objectContaining({
          role: 'assistant',
          content: 'A day pass costs 150.00 EUR.',
        }),
      );
    });
  });

  test('a photo turn skips the search', async () => {
    mockWebSearchEnabled = true;
    mockChatPipeline = ModelPipeline.imageTextToText;
    const screen = await render(
      <ChatScreen
        conversationId={7}
        messages={[]}
        onConversationCreated={jest.fn()}
      />,
    );

    await act(async () => {
      await inputBar(screen).props.onAttachImage();
    });
    await send(screen, 'what is this?');

    expect(mockPrepareWebSearchTurn).not.toHaveBeenCalled();
    expect(mockChat.ask).toHaveBeenCalled();
  });
});
