import React from 'react';
import { AppState, AppStateStatus, StyleSheet, ViewStyle } from 'react-native';
import { render, act, waitFor } from '@testing-library/react-native';

import { mockUseModels } from 'jest/mock/hooks';
import { mockUseSafeAreaInsets } from 'jest/mock/node-modules';
import { buildModel } from 'jest/factories/model';
import { buildConversation } from 'jest/factories/conversation';
import { ModelPipeline } from 'types';
import { getAppState, setAppState, DEFAULT_ASSISTANT_CONFIG } from 'database';
import {
  getModelById,
  getConversationById,
  getMessagesByConversationId,
  insertConversation,
  insertMessage,
} from 'repositories';
import type { ConversationSyncListener } from 'services';
import { ChatScreen } from 'screens';

import { ChatRoot } from '../ChatRoot';

// ChatScreen stays real; wrapping it in a jest.fn lets a test read the props the
// navigator hands it (test-renderer only exposes host elements).
jest.mock('../../screens/ChatScreen/ChatScreen', () => {
  const actual = jest.requireActual('../../screens/ChatScreen/ChatScreen');
  return { ...actual, ChatScreen: jest.fn(actual.ChatScreen) };
});
const renderedConversationId = () =>
  jest.mocked(ChatScreen).mock.lastCall?.[0].conversationId;

const mockChatInstance = {
  setChatHistory: jest.fn(async (_history: unknown[] = []) => {}),
  getChatHistory: jest.fn(async () => []),
  stopGeneration: jest.fn(),
  ask: jest.fn(),
};
const mockChatRef: { current: typeof mockChatInstance | undefined } = {
  current: undefined,
};
// The slot creates resolve to whether they ended up serving the model — false
// when a dispose superseded the load (see useNativeSlot).
const mockCreateChat = jest.fn(async () => {
  mockChatRef.current = mockChatInstance;
  return true;
});
const mockDisposeChat = jest.fn(() => {
  mockChatRef.current = undefined;
});
// The speech slots track a live instance like the real ones, so the navigator
// can tell a loaded engine (reloaded after an option change) from one nobody
// has used yet (left unloaded).
const mockTtsRef: { current: object | undefined } = { current: undefined };
const mockSttRef: { current: object | undefined } = { current: undefined };
const mockVadRef: { current: object | undefined } = { current: undefined };
const mockCreateTts = jest.fn(async (_opts: object) => {
  mockTtsRef.current = {};
  return true;
});
const mockDisposeTts = jest.fn(() => {
  mockTtsRef.current = undefined;
});
const mockCreateStt = jest.fn(async (_opts: object) => {
  mockSttRef.current = {};
  return true;
});
const mockDisposeStt = jest.fn(() => {
  mockSttRef.current = undefined;
});
const mockCreateVad = jest.fn(async (_opts: object) => {
  mockVadRef.current = {};
  return true;
});
const mockDisposeVad = jest.fn(() => {
  mockVadRef.current = undefined;
});
// These suites only exercise text models; mock-prefixed so the jest.mock
// factory may reference it (out-of-scope enums are rejected otherwise).
const mockChatPipeline = ModelPipeline.textGeneration;

// Built once, not per useAiService() call: the real provider hands down slots
// whose identity is stable, and several consumer effects key off it.
const mockSlots = {
  chat: {
    ref: mockChatRef,
    create: mockCreateChat,
    dispose: mockDisposeChat,
    borrow: jest.fn(),
  },
  tts: {
    ref: mockTtsRef,
    create: mockCreateTts,
    dispose: mockDisposeTts,
    borrow: jest.fn(),
  },
  stt: {
    ref: mockSttRef,
    create: mockCreateStt,
    dispose: mockDisposeStt,
    borrow: jest.fn(),
  },
  vad: {
    ref: mockVadRef,
    create: mockCreateVad,
    dispose: mockDisposeVad,
    borrow: jest.fn(),
  },
};

// The real on-demand loader, run against the mocked slots, and captured so a
// test can stand in for the first use of a speech engine.
let mockEnsureVoiceEngine: (slot: string) => Promise<boolean> = async () =>
  false;

// What the OS says about the system models (Apple Intelligence), driven by
// the tests; downloaded models (id >= 0) are always usable.
let mockSystemModelStates: Record<number, { status: string }> = {};
// What systemModels' releaseChatSlotIfUnusable does: empty the chat slot.
const mockReleaseChatSlotIfUnusable = jest.fn();

jest.mock('services', () => ({
  ...jest.requireActual('services/webSearch'),
  isModelUsable: (
    id: number,
    states: Record<number, { status: string }> = mockSystemModelStates,
  ) => id >= 0 || states[id]?.status === 'available',
  releaseChatSlotIfUnusable: () => mockReleaseChatSlotIfUnusable(),
  useAiService: () => {
    const { useEnsureVoiceEngine } = jest.requireActual(
      '../../services/ai/voiceEngines',
    );
    mockEnsureVoiceEngine = useEnsureVoiceEngine(mockSlots);
    return {
      slots: mockSlots,
      chatPipeline: mockChatPipeline,
      // Read on render, like the real slot's published state: ready once a
      // create has handed the chat over, not loaded after a dispose.
      chatState: mockChatRef.current ? 'ready' : 'notLoaded',
      vadState: 'notLoaded',
      ensureVoiceEngine: mockEnsureVoiceEngine,
    };
  },
  VOICE_SLOTS: ['tts', 'stt', 'vad'],
  AiModelState: {
    NotLoaded: 'notLoaded',
    Loading: 'loading',
    Ready: 'ready',
    Error: 'error',
  },
  subscribeToolInvocations: jest.fn(() => jest.fn()),
  // Capture the sync listener so a test can drive a voice-turn notification.
  subscribeConversationSync: jest.fn((listener: ConversationSyncListener) => {
    mockConversationSyncListener = listener;
    return jest.fn();
  }),
}));

// The starter selection is random; pin it so showEmptyChat can wait on a
// known starter.
jest.mock(
  '../../screens/ChatScreen/components/MessageStarters/starters',
  () => ({
    pickStarterIds: () => ['planParisTrip'],
  }),
);

jest.mock('repositories', () => ({
  getModelById: jest.fn(),
  getConversationById: jest.fn(),
  getMessagesByConversationId: jest.fn(),
  insertConversation: jest.fn(),
  insertMessage: jest.fn(),
  getConversationDigest: jest.fn(() => Promise.resolve(null)),
  setConversationDigest: jest.fn(() => Promise.resolve()),
}));

// Drive whether a system dialog the app launched (photo library, document
// picker, microphone permission prompt) is on screen, so a test can assert the
// navigator distinguishes that from a real background. Everything else in
// 'helpers' stays real.
let mockForegroundHeld = false;
jest.mock('helpers', () => ({
  ...jest.requireActual('helpers'),
  isForegroundHeld: () => mockForegroundHeld,
}));

const mockGetModelById = getModelById as jest.Mock;
const mockGetConversationById = getConversationById as jest.Mock;
const mockGetMessagesByConversationId =
  getMessagesByConversationId as jest.Mock;
const mockInsertConversation = insertConversation as jest.Mock;
const mockInsertMessage = insertMessage as jest.Mock;

// Captures the handler the navigator registers so tests can drive OS
// background/foreground transitions directly.
let appStateHandler: (state: AppStateStatus) => void = () => {};

// Captures the conversation-sync listener so a test can simulate a voice turn
// persisting messages (VoiceAssistantScreen → notifyConversationSync).
let mockConversationSyncListener: ConversationSyncListener = () => {};

beforeEach(async () => {
  mockSystemModelStates = {};
  mockReleaseChatSlotIfUnusable.mockImplementation(() =>
    setAppState({ modelIdInUse: undefined, conversationIdInUse: undefined }),
  );
  mockForegroundHeld = false;
  appStateHandler = () => {};
  mockConversationSyncListener = () => {};
  jest
    .spyOn(AppState, 'addEventListener')
    .mockImplementation((_event, handler) => {
      appStateHandler = handler as (state: AppStateStatus) => void;
      return { remove: jest.fn() } as never;
    });
  mockUseModels.mockReturnValue({ models: [buildModel(0)], loading: false });
  mockChatRef.current = undefined;
  mockCreateChat.mockClear();
  mockDisposeChat.mockClear();
  mockTtsRef.current = undefined;
  mockSttRef.current = undefined;
  mockVadRef.current = undefined;
  mockCreateTts.mockClear();
  mockDisposeTts.mockClear();
  mockCreateStt.mockClear();
  mockDisposeStt.mockClear();
  mockCreateVad.mockClear();
  mockDisposeVad.mockClear();
  mockChatInstance.setChatHistory.mockReset().mockResolvedValue(undefined);
  mockChatInstance.ask.mockReset().mockImplementation(async function* () {
    yield 'hello';
  });
  mockGetModelById.mockReset().mockResolvedValue(buildModel(0));
  mockGetConversationById.mockReset();
  mockGetMessagesByConversationId.mockReset().mockResolvedValue([]);
  mockInsertConversation.mockReset().mockResolvedValue(9);
  mockInsertMessage.mockReset().mockResolvedValue(1);
  // Reset the real appState store between tests. The message starters (off by
  // default) are on: they are what shows the chat screen is up and empty.
  await setAppState({
    modelIdInUse: undefined,
    ttsModelIdInUse: undefined,
    sttModelIdInUse: undefined,
    vadModelIdInUse: undefined,
    conversationIdInUse: undefined,
    assistantConfig: { ...DEFAULT_ASSISTANT_CONFIG, messageStarters: true },
  });
});

// What mountModelAndCreateChat derives from DEFAULT_ASSISTANT_CONFIG.
const defaultCreateChatOpts = {
  systemPrompt: DEFAULT_ASSISTANT_CONFIG.systemPrompt,
  sampler: { preset: 'temperature', temperature: 0.8 },
  contextSize: DEFAULT_ASSISTANT_CONFIG.contextSize,
  thinking: true,
  toolCalling: DEFAULT_ASSISTANT_CONFIG.toolCalling,
};

// InputBar is host-mocked ('InputBar'), so it's found by host type.
const getInputBar = (screen: Awaited<ReturnType<typeof render>>) => {
  const [bar] = screen.container.queryAll(node => node.type === 'InputBar');
  return bar;
};

// An empty chat offers the message starters above the input bar (turned on in
// beforeEach); wait for the
// chat screen to mount and confirm that empty state is visible.
const showEmptyChat = async (screen: Awaited<ReturnType<typeof render>>) => {
  await waitFor(() => {
    expect(
      screen.getByText('components.messageStarters.planParisTrip.title'),
    ).toBeTruthy();
  });
  // The starters render before the navigator has finished building the
  // session; flush the trailing history/conversation updates inside act() so
  // they don't land after the test ends.
  await act(async () => {});
};

// Type a message into the input bar and send it, the way the user opens a
// conversation the chat screen has to create for itself.
const sendMessage = async (
  screen: Awaited<ReturnType<typeof render>>,
  text: string,
) => {
  const bar = getInputBar(screen);
  await act(() => bar.props.onChangeText(text));
  await act(async () => {
    await getInputBar(screen).props.onSend();
  });
};

test('shows NoModelDownloadedScreen when no model is downloaded', async () => {
  mockUseModels.mockReturnValue({ models: [], loading: false });

  const screen = await render(<ChatRoot />);

  expect(
    screen.getByText('screens.noModelDownloaded.noModelAvailable'),
  ).toBeTruthy();
});

test('shows the loading screen while models are still loading', async () => {
  // Even with a model in use, the no-model placeholders must not flash before
  // the models query resolves.
  mockUseModels.mockReturnValue({ models: [], loading: true });
  await setAppState({ modelIdInUse: 0 });

  const screen = await render(<ChatRoot />);

  expect(
    screen.queryByText('screens.noModelDownloaded.noModelAvailable'),
  ).toBeNull();
  expect(
    screen.queryByText('screens.noModelSelected.pleaseSelectAModel'),
  ).toBeNull();

  // A model is in use, so a session starts asynchronously; flush it so its
  // state updates are wrapped in act and don't leak past the test.
  await waitFor(() =>
    expect(mockChatInstance.setChatHistory).toHaveBeenCalled(),
  );
});

test('shows NoModelSelectedScreen and starts no session when no model is in use', async () => {
  const screen = await render(<ChatRoot />);

  expect(
    screen.getByText('screens.noModelSelected.pleaseSelectAModel'),
  ).toBeTruthy();
  expect(mockCreateChat).not.toHaveBeenCalled();
});

test('mounts the in-use model and shows the empty chat', async () => {
  await setAppState({ modelIdInUse: 0 });

  const screen = await render(<ChatRoot />);

  await showEmptyChat(screen);
  expect(mockCreateChat).toHaveBeenCalledWith({
    model: buildModel(0),
    ...defaultCreateChatOpts,
  });
  expect(mockChatInstance.setChatHistory).toHaveBeenCalledWith([]);
});

test('never loads a system model the OS will not run, and lets go of its slot', async () => {
  const apple = buildModel(-1);
  mockUseModels.mockReturnValue({ models: [buildModel(0)], loading: false });
  mockGetModelById.mockResolvedValue(apple);
  mockSystemModelStates = { [-1]: { status: 'preparing' } };
  await setAppState({ modelIdInUse: -1 });

  const screen = await render(<ChatRoot />);

  // Not stuck loading: the select-a-model screen shows instead.
  await waitFor(() =>
    expect(
      screen.getByText('screens.noModelSelected.pleaseSelectAModel'),
    ).toBeTruthy(),
  );
  expect(mockReleaseChatSlotIfUnusable).toHaveBeenCalled();
  expect(mockCreateChat).not.toHaveBeenCalled();
  expect(screen.queryByText('common.somethingWentWrong')).toBeNull();
});

test('an unusable system model whose slot could not be released shows the error screen', async () => {
  mockGetModelById.mockResolvedValue(buildModel(-1));
  mockSystemModelStates = { [-1]: { status: 'preparing' } };
  mockReleaseChatSlotIfUnusable.mockResolvedValue(undefined);
  await setAppState({ modelIdInUse: -1 });

  const screen = await render(<ChatRoot />);

  await waitFor(() =>
    expect(screen.getByText('common.somethingWentWrong')).toBeTruthy(),
  );
  expect(mockCreateChat).not.toHaveBeenCalled();
});

test('a system model let go of while in use swaps the chat for NoModelSelectedScreen', async () => {
  const apple = buildModel(-1);
  mockUseModels.mockReturnValue({
    models: [apple, buildModel(0)],
    loading: false,
  });
  mockGetModelById.mockResolvedValue(apple);
  mockSystemModelStates = { [-1]: { status: 'available' } };
  await setAppState({ modelIdInUse: -1 });

  const screen = await render(<ChatRoot />);
  await showEmptyChat(screen);
  mockDisposeChat.mockClear();

  // What refreshSystemModels does once Apple Intelligence is switched off.
  mockSystemModelStates = { [-1]: { status: 'unavailable' } };
  mockUseModels.mockReturnValue({ models: [buildModel(0)], loading: false });
  await act(async () => {
    await setAppState({
      modelIdInUse: undefined,
      conversationIdInUse: undefined,
    });
  });

  expect(mockDisposeChat).toHaveBeenCalled();
  expect(
    screen.getByText('screens.noModelSelected.pleaseSelectAModel'),
  ).toBeTruthy();
});

test('placeholder screens keep clear of the side insets (iPhone Duo folded rail)', async () => {
  mockUseSafeAreaInsets.mockReturnValue({
    top: 0,
    right: 84,
    bottom: 34,
    left: 0,
  });

  try {
    const screen = await render(<ChatRoot />);

    const text = screen.getByText('screens.noModelSelected.pleaseSelectAModel');
    let node = text.parent;
    let padded: ViewStyle | undefined;

    while (node && !padded) {
      const style = StyleSheet.flatten(node.props.style) as
        ViewStyle | undefined;
      if (style?.paddingRight !== undefined) {
        padded = style;
      }
      node = node.parent;
    }

    expect(padded).toMatchObject({ paddingLeft: 0, paddingRight: 84 });
  } finally {
    mockUseSafeAreaInsets.mockReturnValue({
      top: 0,
      right: 0,
      bottom: 0,
      left: 0,
    });
  }
});

test('shows the error screen when the in-use model cannot be resolved', async () => {
  mockGetModelById.mockResolvedValue(undefined);
  await setAppState({ modelIdInUse: 0 });

  const screen = await render(<ChatRoot />);

  await waitFor(() =>
    expect(screen.getByText('common.somethingWentWrong')).toBeTruthy(),
  );
  expect(mockCreateChat).not.toHaveBeenCalled();
});

test('disposes and rebuilds the chat when the in-use model changes', async () => {
  await setAppState({ modelIdInUse: 0 });
  mockGetModelById.mockImplementation(async (id: number) => buildModel(id));

  const screen = await render(<ChatRoot />);
  await showEmptyChat(screen);

  await act(async () => {
    await setAppState({ modelIdInUse: 1, conversationIdInUse: undefined });
  });

  expect(mockDisposeChat).toHaveBeenCalledTimes(1);
  await waitFor(() => expect(mockCreateChat).toHaveBeenCalledTimes(2));
  expect(mockCreateChat).toHaveBeenLastCalledWith({
    model: buildModel(1),
    ...defaultCreateChatOpts,
  });
});

test('a model switch keeps the chat on screen, inert, behind a loading toast', async () => {
  mockUseModels.mockReturnValue({
    models: [buildModel(0), buildModel(1)],
    loading: false,
  });
  mockGetModelById.mockImplementation(async (id: number) => buildModel(id));
  await setAppState({ modelIdInUse: 0 });

  const screen = await render(<ChatRoot />);
  await showEmptyChat(screen);
  expect(getInputBar(screen).props.disabled).toBe(false);

  // Hold the next load open so the loading state is observable.
  let finishLoad = () => {};
  mockCreateChat.mockImplementationOnce(
    () =>
      new Promise<boolean>(resolve => {
        finishLoad = () => {
          mockChatRef.current = mockChatInstance;
          resolve(true);
        };
      }),
  );

  jest.useFakeTimers();
  try {
    await act(async () => {
      await setAppState({ modelIdInUse: 1 });
    });

    // No full-screen spinner takes over: the chat is still on screen and
    // nothing can be typed or sent into a chat that isn't loaded yet. The
    // toast waits out the show delay, so a near-instant load never flashes it.
    expect(
      screen.getByText('components.messageStarters.planParisTrip.title'),
    ).toBeTruthy();
    expect(getInputBar(screen).props.disabled).toBe(true);
    expect(screen.queryByText('screens.loadingScreen.loadingModel')).toBeNull();

    await act(async () => {
      jest.advanceTimersByTime(500);
    });
    expect(screen.getByText('screens.loadingScreen.loadingModel')).toBeTruthy();

    await act(async () => {
      finishLoad();
    });

    // The chat is usable at once; the toast lingers out its minimum time.
    expect(getInputBar(screen).props.disabled).toBe(false);
    expect(screen.getByText('screens.loadingScreen.loadingModel')).toBeTruthy();

    await act(async () => {
      jest.advanceTimersByTime(1000);
    });
    expect(screen.queryByText('screens.loadingScreen.loadingModel')).toBeNull();
  } finally {
    jest.useRealTimers();
  }
});

test('disposes and rebuilds the chat when the assistant config changes', async () => {
  await setAppState({ modelIdInUse: 0 });

  const screen = await render(<ChatRoot />);
  await showEmptyChat(screen);

  await act(async () => {
    await setAppState({
      assistantConfig: {
        temperature: 1.5,
        systemPrompt: 'Talk like a pirate.',
        thinking: false,
        toolCalling: false,
        contextSize: 2000,
        messageStarters: false,
        ttsVoice: 'M1',
        ttsLanguage: 'en',
      },
    });
  });

  expect(mockDisposeChat).toHaveBeenCalledTimes(1);
  await waitFor(() => expect(mockCreateChat).toHaveBeenCalledTimes(2));
  expect(mockCreateChat).toHaveBeenLastCalledWith({
    model: buildModel(0),
    systemPrompt: 'Talk like a pirate.',
    sampler: { preset: 'temperature', temperature: 1.5 },
    contextSize: 2000,
    thinking: false,
    toolCalling: false,
  });
});

test('toggling message starters keeps the loaded chat', async () => {
  await setAppState({ modelIdInUse: 0 });

  const screen = await render(<ChatRoot />);
  await showEmptyChat(screen);

  await act(async () => {
    await setAppState({
      assistantConfig: { ...DEFAULT_ASSISTANT_CONFIG, messageStarters: false },
    });
  });

  expect(
    screen.queryByText('components.messageStarters.planParisTrip.title'),
  ).toBeNull();
  expect(mockDisposeChat).not.toHaveBeenCalled();
  expect(mockCreateChat).toHaveBeenCalledTimes(1);
});

// What a first use of the speech engine does (a read-aloud, a dictation, the
// voice assistant opening).
const firstUse = (slot: 'tts' | 'stt' | 'vad') =>
  act(async () => {
    await mockEnsureVoiceEngine(slot);
  });

test('loads no speech engine at launch', async () => {
  await setAppState({
    modelIdInUse: 0,
    ttsModelIdInUse: 5,
    sttModelIdInUse: 11,
    vadModelIdInUse: 12,
  });

  const screen = await render(<ChatRoot />);
  await showEmptyChat(screen);

  // Only the chat model loads up front; the others wait for their first use.
  expect(mockCreateChat).toHaveBeenCalledTimes(1);
  expect(mockCreateTts).not.toHaveBeenCalled();
  expect(mockCreateStt).not.toHaveBeenCalled();
  expect(mockCreateVad).not.toHaveBeenCalled();
});

test('loads a non-Supertonic TTS model with no voice or language', async () => {
  // Selection clears voice/language for non-Supertonic engines (see
  // resolveTtsPrefs), so the loader reads an empty pair straight from the
  // config and a Kokoro model keeps its own built-in defaults.
  await setAppState({
    ttsModelIdInUse: 5,
    assistantConfig: { ...DEFAULT_ASSISTANT_CONFIG },
  });
  mockGetModelById.mockResolvedValue(
    buildModel(5, { pipeline: ModelPipeline.textToSpeech, family: 'Kokoro' }),
  );

  await render(<ChatRoot />);
  await firstUse('tts');

  expect(mockCreateTts).toHaveBeenLastCalledWith({
    model: expect.objectContaining({ id: 5, family: 'Kokoro' }),
    voice: undefined,
    language: undefined,
  });
});

test('forwards the chosen voice and language to a Supertonic model', async () => {
  await setAppState({
    ttsModelIdInUse: 7,
    assistantConfig: {
      ...DEFAULT_ASSISTANT_CONFIG,
      ttsVoice: 'F3',
      ttsLanguage: 'de',
    },
  });
  mockGetModelById.mockResolvedValue(
    buildModel(7, {
      pipeline: ModelPipeline.textToSpeech,
      family: 'Supertonic',
    }),
  );

  await render(<ChatRoot />);
  await firstUse('tts');

  expect(mockCreateTts).toHaveBeenLastCalledWith({
    model: expect.objectContaining({ id: 7, family: 'Supertonic' }),
    voice: 'F3',
    language: 'de',
  });
});

test('loads nothing on first use when no model is selected for the slot', async () => {
  await render(<ChatRoot />);

  let loaded = true;
  await act(async () => {
    loaded = await mockEnsureVoiceEngine('stt');
  });

  expect(loaded).toBe(false);
  expect(mockCreateStt).not.toHaveBeenCalled();
});

test('loads the selected STT model on first use', async () => {
  await setAppState({ sttModelIdInUse: 11 });
  mockGetModelById.mockResolvedValue(
    buildModel(11, {
      pipeline: ModelPipeline.speechToText,
      family: 'Whisper',
    }),
  );

  await render(<ChatRoot />);
  await firstUse('stt');

  expect(mockCreateStt).toHaveBeenLastCalledWith({
    model: expect.objectContaining({ id: 11 }),
  });
});

test('forwards the chosen transcription language to the STT engine', async () => {
  await setAppState({
    sttModelIdInUse: 11,
    assistantConfig: { ...DEFAULT_ASSISTANT_CONFIG, sttLanguage: 'da' },
  });
  mockGetModelById.mockResolvedValue(
    buildModel(11, {
      pipeline: ModelPipeline.speechToText,
      family: 'Whisper',
    }),
  );

  await render(<ChatRoot />);
  await firstUse('stt');

  expect(mockCreateStt).toHaveBeenLastCalledWith({
    model: expect.objectContaining({ id: 11 }),
    language: 'da',
  });
});

test('reloads a loaded STT engine when the transcription language changes', async () => {
  // The language is fixed at load time, so switching it has to tear the engine
  // down and reopen it even though the selected model is unchanged.
  await setAppState({
    sttModelIdInUse: 11,
    assistantConfig: { ...DEFAULT_ASSISTANT_CONFIG, sttLanguage: 'da' },
  });
  mockGetModelById.mockResolvedValue(
    buildModel(11, {
      pipeline: ModelPipeline.speechToText,
      family: 'Whisper',
    }),
  );

  await render(<ChatRoot />);
  await firstUse('stt');
  expect(mockCreateStt).toHaveBeenCalledTimes(1);

  await act(async () => {
    await setAppState({
      assistantConfig: { ...DEFAULT_ASSISTANT_CONFIG, sttLanguage: undefined },
    });
  });

  expect(mockDisposeStt).toHaveBeenCalledTimes(1);
  await waitFor(() => expect(mockCreateStt).toHaveBeenCalledTimes(2));
  expect(mockCreateStt).toHaveBeenLastCalledWith({
    model: expect.objectContaining({ id: 11 }),
    language: undefined,
  });
});

test('leaves an unused STT engine unloaded when the transcription language changes', async () => {
  await setAppState({
    sttModelIdInUse: 11,
    assistantConfig: { ...DEFAULT_ASSISTANT_CONFIG, sttLanguage: 'da' },
  });

  await render(<ChatRoot />);

  await act(async () => {
    await setAppState({
      assistantConfig: { ...DEFAULT_ASSISTANT_CONFIG, sttLanguage: undefined },
    });
  });

  // Nothing had loaded it, so nothing reloads it: its first use will.
  expect(mockCreateStt).not.toHaveBeenCalled();
});

test('disposes the STT engine when the transcription model changes', async () => {
  mockGetModelById.mockResolvedValue(
    buildModel(11, {
      pipeline: ModelPipeline.speechToText,
      family: 'Whisper',
    }),
  );

  await render(<ChatRoot />);

  await act(async () => {
    await setAppState({ sttModelIdInUse: 11 });
  });
  await firstUse('stt');
  expect(mockCreateStt).toHaveBeenCalledTimes(1);

  // Clearing the slot tears the engine down without reloading.
  await act(async () => {
    await setAppState({ sttModelIdInUse: undefined });
  });
  expect(mockDisposeStt).toHaveBeenCalled();
  expect(mockCreateStt).toHaveBeenCalledTimes(1);
});

test('unloads the speech engines on background and leaves them for their next use', async () => {
  await setAppState({
    modelIdInUse: 0,
    sttModelIdInUse: 11,
    vadModelIdInUse: 12,
  });
  mockGetModelById.mockImplementation(async (id: number) =>
    id === 11
      ? buildModel(11, { pipeline: ModelPipeline.speechToText })
      : id === 12
        ? buildModel(12, { pipeline: ModelPipeline.voiceActivityDetection })
        : buildModel(id),
  );

  const screen = await render(<ChatRoot />);
  await showEmptyChat(screen);
  await firstUse('stt');
  await firstUse('vad');

  await act(async () => {
    appStateHandler('background');
  });
  expect(mockDisposeStt).toHaveBeenCalledTimes(1);
  expect(mockDisposeVad).toHaveBeenCalledTimes(1);

  // The resume only waits for the chat model.
  await act(async () => {
    appStateHandler('active');
  });
  await waitFor(() => expect(mockCreateChat).toHaveBeenCalledTimes(2));
  expect(mockCreateStt).toHaveBeenCalledTimes(1);
  expect(mockCreateVad).toHaveBeenCalledTimes(1);
});

test('loads the selected VAD model on first use', async () => {
  await setAppState({ vadModelIdInUse: 12 });
  mockGetModelById.mockResolvedValue(
    buildModel(12, {
      pipeline: ModelPipeline.voiceActivityDetection,
      family: 'Silero',
    }),
  );

  await render(<ChatRoot />);
  await firstUse('vad');

  expect(mockCreateVad).toHaveBeenLastCalledWith({
    model: expect.objectContaining({ id: 12 }),
  });
});

test('reloads a loaded VAD engine when the detection model changes', async () => {
  mockGetModelById.mockImplementation(async (id: number) =>
    buildModel(id, { pipeline: ModelPipeline.voiceActivityDetection }),
  );
  await setAppState({ vadModelIdInUse: 12 });

  await render(<ChatRoot />);
  await firstUse('vad');

  await act(async () => {
    await setAppState({ vadModelIdInUse: 13 });
  });

  expect(mockDisposeVad).toHaveBeenCalledTimes(1);
  await waitFor(() => expect(mockCreateVad).toHaveBeenCalledTimes(2));
  expect(mockCreateVad).toHaveBeenLastCalledWith({
    model: expect.objectContaining({ id: 13 }),
  });
});

test('stops a running generation when switching to another conversation', async () => {
  await setAppState({ modelIdInUse: 0 });
  mockGetConversationById.mockImplementation(async (id: number) =>
    buildConversation(id, { modelId: 0 }),
  );

  const screen = await render(<ChatRoot />);
  await showEmptyChat(screen);
  mockChatInstance.stopGeneration.mockClear();

  // A drawer pick on the same model keeps the native chat, so the switch
  // itself has to stop whatever it is still generating.
  await act(async () => {
    await setAppState({ conversationIdInUse: 4 });
  });

  expect(mockChatInstance.stopGeneration).toHaveBeenCalledTimes(1);
});

test('a slower, superseded history load does not land over the newer one', async () => {
  await setAppState({ modelIdInUse: 0 });
  mockGetConversationById.mockImplementation(async (id: number) =>
    buildConversation(id, { modelId: 0 }),
  );

  const screen = await render(<ChatRoot />);
  await showEmptyChat(screen);

  // Conversation 4's messages come back only after 5's have.
  let finishFirst: (messages: never[]) => void = () => {};
  mockGetMessagesByConversationId
    .mockImplementationOnce(
      () =>
        new Promise(resolve => {
          finishFirst = resolve;
        }),
    )
    .mockResolvedValueOnce([]);
  mockChatInstance.setChatHistory.mockClear();

  await act(async () => {
    await setAppState({ conversationIdInUse: 4 });
  });
  await act(async () => {
    await setAppState({ conversationIdInUse: 5 });
  });
  await waitFor(() => expect(renderedConversationId()).toBe(5));

  await act(async () => {
    finishFirst([]);
  });

  // Neither the screen nor the native chat goes back to conversation 4.
  expect(renderedConversationId()).toBe(5);
  expect(mockChatInstance.setChatHistory).toHaveBeenCalledTimes(1);
});

test('injects restored assistant messages with an empty toolCalls array', async () => {
  mockGetConversationById.mockResolvedValue({
    id: 5,
    title: 'Chat 5',
    lastUsed: 'now',
    modelId: 0,
  });
  mockGetMessagesByConversationId.mockResolvedValue([
    {
      id: 1,
      conversationId: 5,
      role: 'user',
      content: 'hi',
      documentsPath: [],
    },
    {
      id: 2,
      conversationId: 5,
      role: 'assistant',
      content: '<think>reasoning</think>answer',
      documentsPath: [],
    },
  ]);
  await setAppState({ modelIdInUse: 0, conversationIdInUse: 5 });

  await render(<ChatRoot />);

  await waitFor(() =>
    expect(mockChatInstance.setChatHistory).toHaveBeenCalled(),
  );
  const injected =
    mockChatInstance.setChatHistory.mock.calls[
      mockChatInstance.setChatHistory.mock.calls.length - 1
    ][0];
  expect(injected).toEqual([
    // A plain user turn, with no attachments to restore as content parts.
    { role: 'user', content: 'hi' },
    // Raw content (incl. <think>) is injected; toolCalls present so the FFI
    // converter doesn't receive null.
    {
      role: 'assistant',
      content: '<think>reasoning</think>answer',
      toolCalls: [],
    },
  ]);
});

test('reloads only the history when the in-use conversation changes', async () => {
  await setAppState({ modelIdInUse: 0 });

  const screen = await render(<ChatRoot />);
  await showEmptyChat(screen);

  mockGetConversationById.mockResolvedValue({
    id: 5,
    title: 'Chat 5',
    lastUsed: 'now',
    modelId: 0,
  });

  await act(async () => {
    await setAppState({ conversationIdInUse: 5 });
  });

  await waitFor(() =>
    expect(mockGetMessagesByConversationId).toHaveBeenCalledWith(5),
  );
  expect(mockDisposeChat).not.toHaveBeenCalled();
  expect(mockCreateChat).toHaveBeenCalledTimes(1);
});

test('a voice turn adopts a freshly created conversation without resetting the chat', async () => {
  await setAppState({ modelIdInUse: 0 });

  const screen = await render(<ChatRoot />);
  await showEmptyChat(screen);

  // The initial empty-history injection is the only native reset we expect.
  await waitFor(() =>
    expect(mockChatInstance.setChatHistory).toHaveBeenCalledTimes(1),
  );

  // The voice assistant persisted a first turn to a brand-new conversation (7).
  mockGetMessagesByConversationId.mockResolvedValue([
    {
      id: 1,
      conversationId: 7,
      role: 'user',
      content: 'hi',
      documentsPath: [],
    },
    {
      id: 2,
      conversationId: 7,
      role: 'assistant',
      content: 'answer',
      documentsPath: [],
      toolInvocations: [],
    },
  ]);

  await act(async () => {
    mockConversationSyncListener({
      conversationId: 7,
      modelId: 0,
      created: true,
    });
  });

  // The conversation is adopted (drawer + next launch) and its history reloaded.
  await waitFor(() =>
    expect(mockGetMessagesByConversationId).toHaveBeenCalledWith(7),
  );
  expect(getAppState().conversationIdInUse).toBe(7);
  // The shared native chat already holds the turn, so it is never re-injected.
  expect(mockChatInstance.setChatHistory).toHaveBeenCalledTimes(1);
  expect(mockDisposeChat).not.toHaveBeenCalled();
  expect(mockCreateChat).toHaveBeenCalledTimes(1);
});

test('a voice turn on the in-use conversation refreshes the display only', async () => {
  mockGetConversationById.mockResolvedValue({
    id: 5,
    title: 'Chat 5',
    lastUsed: 'now',
    modelId: 0,
  });
  await setAppState({ modelIdInUse: 0, conversationIdInUse: 5 });

  await render(<ChatRoot />);
  await waitFor(() =>
    expect(mockGetMessagesByConversationId).toHaveBeenCalledWith(5),
  );
  const resetsBeforeSync = mockChatInstance.setChatHistory.mock.calls.length;
  mockGetMessagesByConversationId.mockClear();

  // A voice turn appended to the already-loaded conversation.
  await act(async () => {
    mockConversationSyncListener({
      conversationId: 5,
      modelId: 0,
      created: false,
    });
  });

  // Display is reloaded, in-use is unchanged, and the chat is not reset again.
  await waitFor(() =>
    expect(mockGetMessagesByConversationId).toHaveBeenCalledWith(5),
  );
  expect(getAppState().conversationIdInUse).toBe(5);
  expect(mockChatInstance.setChatHistory).toHaveBeenCalledTimes(
    resetsBeforeSync,
  );
});

// A voice turn files itself under the conversation in use when it started; the
// user may have opened another one before it lands.
test.each([
  ['a conversation the user has left', { conversationId: 3, created: false }],
  [
    'one it created after the user opened another',
    { conversationId: 7, created: true },
  ],
])(
  'a voice turn landing on %s leaves the user where they are',
  async (_case, sync) => {
    mockGetConversationById.mockResolvedValue({
      id: 5,
      title: 'Chat 5',
      lastUsed: 'now',
      modelId: 0,
    });
    await setAppState({ modelIdInUse: 0, conversationIdInUse: 5 });

    await render(<ChatRoot />);
    await waitFor(() =>
      expect(mockGetMessagesByConversationId).toHaveBeenCalledWith(5),
    );
    mockGetMessagesByConversationId.mockClear();

    await act(async () => {
      mockConversationSyncListener({ ...sync, modelId: 0 });
    });

    expect(getAppState().conversationIdInUse).toBe(5);
    expect(mockGetMessagesByConversationId).not.toHaveBeenCalled();
  },
);

test('a voice turn that opened a conversation on another model is not adopted', async () => {
  await setAppState({ modelIdInUse: 0 });

  const screen = await render(<ChatRoot />);
  await showEmptyChat(screen);
  mockGetMessagesByConversationId.mockClear();

  // The turn ran on model 1; the user switched to model 0 before it landed.
  await act(async () => {
    mockConversationSyncListener({
      conversationId: 7,
      modelId: 1,
      created: true,
    });
  });

  expect(getAppState().conversationIdInUse).toBeUndefined();
  expect(mockGetMessagesByConversationId).not.toHaveBeenCalled();
});

test('switching conversations keeps the chat screen mounted (no loading flash)', async () => {
  await setAppState({ modelIdInUse: 0 });

  const screen = await render(<ChatRoot />);
  await showEmptyChat(screen);

  mockGetConversationById.mockResolvedValue({
    id: 5,
    title: 'Chat 5',
    lastUsed: 'now',
    modelId: 0,
  });
  mockGetMessagesByConversationId.mockResolvedValue([
    {
      id: 1,
      conversationId: 5,
      role: 'user',
      content: 'hi',
      documentsPath: [],
    },
  ]);

  // Make the (non-empty) history injection hang so we can observe the in-between
  // state; the empty initial load already resolved above.
  let resolveSetHistory: () => void = () => {};
  mockChatInstance.setChatHistory.mockImplementation((history = []) =>
    history.length === 0
      ? Promise.resolve()
      : new Promise<void>(resolve => {
          resolveSetHistory = resolve;
        }),
  );

  await act(async () => {
    setAppState({ conversationIdInUse: 5 });
  });

  // History injection is still pending. The old design flipped status to Loading
  // (unmounting ChatScreen for the loading screen); the new design stays Ready, so
  // ChatScreen stays mounted, and while the history is pending it holds back the
  // empty-chat starters instead of flashing them.
  expect(getInputBar(screen)).toBeTruthy();
  expect(
    screen.queryByText('components.messageStarters.planParisTrip.title'),
  ).toBeNull();

  await act(async () => {
    resolveSetHistory();
  });
});

test('sending the first message persists in use without reloading the chat', async () => {
  await setAppState({ modelIdInUse: 0 });

  const screen = await render(<ChatRoot />);
  await showEmptyChat(screen);
  // Only the initial empty load so far.
  expect(mockChatInstance.setChatHistory).toHaveBeenCalledTimes(1);

  const bar = getInputBar(screen);
  await act(() => bar.props.onChangeText('first message'));
  await act(async () => {
    await getInputBar(screen).props.onSend();
  });

  // The new conversation is recorded as in use...
  expect(getAppState().conversationIdInUse).toBe(9);
  // ...but the navigator did NOT reload (no extra history load, no remount).
  expect(mockGetMessagesByConversationId).not.toHaveBeenCalled();
  expect(mockChatInstance.setChatHistory).toHaveBeenCalledTimes(1);
});

test('clearing the conversation after a load error reloads and recovers', async () => {
  // A conversation whose history fails to inject puts the session in error.
  mockGetConversationById.mockResolvedValue({
    id: 5,
    title: 'Chat 5',
    lastUsed: 'now',
    modelId: 0,
  });
  mockGetMessagesByConversationId.mockResolvedValue([
    {
      id: 1,
      conversationId: 5,
      role: 'user',
      content: 'hi',
      documentsPath: [],
    },
  ]);
  mockChatInstance.setChatHistory.mockImplementation(async (history = []) => {
    if (history.length > 0) {
      throw new Error('setChatHistory boom');
    }
  });
  await setAppState({ modelIdInUse: 0, conversationIdInUse: 5 });

  const screen = await render(<ChatRoot />);
  await waitFor(() =>
    expect(screen.getByText('common.somethingWentWrong')).toBeTruthy(),
  );

  // "New Chat" clears the conversation; the empty reload must clear the error.
  await act(async () => {
    await setAppState({ conversationIdInUse: undefined });
  });

  await showEmptyChat(screen);
});

test('unloads the chat on background and rebuilds it on foreground', async () => {
  await setAppState({ modelIdInUse: 0 });

  const screen = await render(<ChatRoot />);
  await showEmptyChat(screen);
  expect(mockCreateChat).toHaveBeenCalledTimes(1);

  // Backgrounding frees the native model.
  await act(async () => {
    appStateHandler('background');
  });
  expect(mockDisposeChat).toHaveBeenCalledTimes(1);

  // Returning to the foreground rebuilds the model + history from scratch.
  await act(async () => {
    appStateHandler('active');
  });
  await waitFor(() => expect(mockCreateChat).toHaveBeenCalledTimes(2));
});

test('a background mid-load is not reported as a failed session', async () => {
  await setAppState({ modelIdInUse: 0 });

  // Hold the launch load open so the background transition lands inside it.
  let finishLoad: (created: boolean) => void = () => {};
  mockCreateChat.mockImplementationOnce(
    () =>
      new Promise<boolean>(resolve => {
        finishLoad = resolve;
      }),
  );

  const screen = await render(<ChatRoot />);
  await waitFor(() => expect(mockCreateChat).toHaveBeenCalledTimes(1));

  // Loads take seconds, so the OS can background us in the middle of one. That
  // releases the slot, and the load in flight then resolves with no chat.
  await act(async () => {
    appStateHandler('background');
  });
  expect(mockDisposeChat).toHaveBeenCalledTimes(1);
  await act(async () => {
    finishLoad(false);
  });

  // A teardown we asked for is not a failed session: reading the empty slot as
  // one is what raised "chat creation failed" behind the error screen.
  expect(screen.queryByText('common.somethingWentWrong')).toBeNull();

  // And the resume still rebuilds the session, all the way to a usable chat.
  await act(async () => {
    appStateHandler('active');
  });
  await showEmptyChat(screen);
  expect(mockCreateChat).toHaveBeenCalledTimes(2);
  expect(getInputBar(screen).props.disabled).toBe(false);
});

test('keeps the model resident when a dialog we launched backgrounds the app', async () => {
  await setAppState({ modelIdInUse: 0 });

  const screen = await render(<ChatRoot />);
  await showEmptyChat(screen);
  expect(mockCreateChat).toHaveBeenCalledTimes(1);

  // Opening the photo library / document picker — or the microphone permission
  // prompt — pauses our Activity, which RN reports as 'background'. The model
  // must stay loaded across it: the composing ChatScreen (its text +
  // attachment) has to survive the round trip, and a voice turn waiting on the
  // permission it just asked for would otherwise be torn down by its own prompt.
  mockForegroundHeld = true;
  await act(async () => {
    appStateHandler('background');
  });
  expect(mockDisposeChat).not.toHaveBeenCalled();

  // Returning from the picker must not rebuild the model either.
  mockForegroundHeld = false;
  await act(async () => {
    appStateHandler('active');
  });
  expect(mockCreateChat).toHaveBeenCalledTimes(1);
});

test('does not unload on the transient inactive state', async () => {
  await setAppState({ modelIdInUse: 0 });

  const screen = await render(<ChatRoot />);
  await showEmptyChat(screen);

  // iOS emits 'inactive' for Control Center / app switcher / Face ID — the
  // model must stay resident, and a following 'active' must not rebuild it.
  await act(async () => {
    appStateHandler('inactive');
  });
  await act(async () => {
    appStateHandler('active');
  });

  expect(mockDisposeChat).not.toHaveBeenCalled();
  expect(mockCreateChat).toHaveBeenCalledTimes(1);
});

test('does not unload on background when no model is in use', async () => {
  const screen = await render(<ChatRoot />);
  expect(
    screen.getByText('screens.noModelSelected.pleaseSelectAModel'),
  ).toBeTruthy();

  await act(async () => {
    appStateHandler('background');
  });
  await act(async () => {
    appStateHandler('active');
  });

  expect(mockDisposeChat).not.toHaveBeenCalled();
  expect(mockCreateChat).not.toHaveBeenCalled();
});

// Both header-menu actions (New Chat, Delete Chat) only clear
// conversationIdInUse — see DrawerNavigator — so these two drive that write on a
// conversation the chat screen created for its first message, which is the state
// the bug needed: the navigator had loaded no conversation and an empty history,
// while the screen held both.
test('New Chat clears a conversation the screen created itself', async () => {
  await setAppState({ modelIdInUse: 0 });
  // Each of the turn's writes checks its conversation still exists (see
  // useChatGeneration), and the one the send below opens does.
  mockGetConversationById.mockResolvedValue(
    buildConversation(9, { modelId: 0 }),
  );

  const screen = await render(<ChatRoot />);
  await showEmptyChat(screen);
  await sendMessage(screen, 'first message');

  expect(getAppState().conversationIdInUse).toBe(9);
  expect(screen.getByText('first message')).toBeTruthy();
  // The navigator records the conversation the screen created as the one it has
  // loaded. Left pointing at none, the reload below would hand the screen the
  // same "no conversation, empty history" it was already given on launch.
  expect(renderedConversationId()).toBe(9);

  // What both header-menu actions do.
  await act(async () => {
    await setAppState({ conversationIdInUse: undefined });
  });

  expect(renderedConversationId()).toBeUndefined();

  // The turn is off the screen and the empty state is back — the title saying
  // "New Chat" while the old conversation stays on screen was the bug.
  expect(screen.queryByText('first message')).toBeNull();
  await showEmptyChat(screen);
  // The native chat was reset too, so the model no longer holds the turn.
  expect(mockChatInstance.setChatHistory).toHaveBeenLastCalledWith([]);
});

test('a message after Delete Chat starts a new conversation, not the deleted one', async () => {
  await setAppState({ modelIdInUse: 0 });
  // The rows that exist, since the turn's writes check for their conversation.
  const rows = new Map([[9, buildConversation(9, { modelId: 0 })]]);
  mockGetConversationById.mockImplementation(async (id: number) =>
    rows.get(id),
  );

  const screen = await render(<ChatRoot />);
  await showEmptyChat(screen);
  await sendMessage(screen, 'first message');

  // Delete Chat clears the conversation in use, then deletes the row.
  await act(async () => {
    await setAppState({ conversationIdInUse: undefined });
  });
  rows.delete(9);

  mockInsertConversation.mockClear().mockResolvedValue(10);
  rows.set(10, buildConversation(10, { modelId: 0 }));
  mockInsertMessage.mockClear();

  await sendMessage(screen, 'second message');

  // The screen no longer holds the deleted conversation, so this message opens
  // a fresh one instead of being written into rows that are gone.
  expect(mockInsertConversation).toHaveBeenCalledTimes(1);
  expect(mockInsertMessage).toHaveBeenNthCalledWith(
    1,
    expect.objectContaining({ conversationId: 10, content: 'second message' }),
  );
  expect(getAppState().conversationIdInUse).toBe(10);
});
