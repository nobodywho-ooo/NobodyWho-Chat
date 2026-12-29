import { renderHook, act } from '@testing-library/react-native';

import { insertMessage } from 'repositories';
import { ChatEngineError, notifyConversationSync } from 'services';
import {
  implicitThinkOpen,
  log,
  resetRecordingModeForTests,
  synthesizeSpeech,
} from 'helpers';
import type { ImplicitThinkOpen } from 'helpers';
import type { Model } from 'types';

import { useVoiceConversation } from '../hooks/useVoiceConversation';

// What the drawer closing has to reach: a turn in flight. Each engine is a
// controllable stand-in, so a test can park the turn in one phase, close the
// screen, and then let that phase land.
const mockChat = {
  ask: jest.fn(),
  stopGeneration: jest.fn(),
  setTemplateVariable: jest.fn(() => Promise.resolve()),
  setToolsEnabled: jest.fn(() => Promise.resolve()),
};
const mockChatRef: { current: typeof mockChat | undefined } = {
  current: mockChat,
};
const mockStt = { transcribePcm: jest.fn() };
// Set by the test that answers with a template-swallowed opening delimiter.
let mockChatThinkOpen: ImplicitThinkOpen | undefined;
const mockTts = { synthesize: jest.fn() };

// Built once, not per useAiService() call: the real provider hands down slots
// whose identity is stable. Borrowing is what keeps a dispose from freeing an
// engine mid-call; here it just hands the call the stand-in.
const mockSlots = {
  chat: {
    ref: mockChatRef,
    create: jest.fn(),
    dispose: jest.fn(),
    borrow: jest.fn(),
  },
  tts: {
    ref: { current: mockTts },
    create: jest.fn(),
    dispose: jest.fn(),
    borrow: (call: (engine: typeof mockTts) => unknown) => call(mockTts),
  },
  stt: {
    ref: { current: mockStt },
    create: jest.fn(),
    dispose: jest.fn(),
    borrow: (call: (engine: typeof mockStt) => unknown) => call(mockStt),
  },
  vad: {
    ref: { current: undefined },
    create: jest.fn(),
    dispose: jest.fn(),
    borrow: jest.fn(),
  },
};

jest.mock('services', () => ({
  useAiService: () => ({
    slots: mockSlots,
    chatState: 'ready',
    chatCanThink: true,
    chatThinkOpen: mockChatThinkOpen,
    sttState: 'ready',
    ttsState: 'ready',
  }),
  AiModelState: {
    NotLoaded: 'notLoaded',
    Loading: 'loading',
    Ready: 'ready',
    Error: 'error',
  },
  ...jest.requireActual('services/ai/chatEngine'),
  ...jest.requireActual('services/chatFailureMessage'),
  subscribeToolInvocations: jest.fn(() => jest.fn()),
  notifyConversationSync: jest.fn(),
  settleConversationDigest: jest.fn(async () => undefined),
  VAD_SAMPLE_RATE: 16000,
}));

// The detector reports whatever this suite needs: a captured question to
// transcribe, and no end-of-speech (the tests drive the stop themselves).
const mockSpeechService = {
  enabled: true,
  reset: jest.fn(),
  release: jest.fn(),
  push: jest.fn(() => false),
  takeSpeechToTranscribe: jest.fn(() => Int16Array.from([1, 2, 3])),
};

jest.mock('hooks', () => ({
  useAppState: () => ({}),
  useSpeechService: () => mockSpeechService,
}));

jest.mock('repositories', () => ({
  insertConversation: jest.fn(async () => 42),
  insertMessage: jest.fn(async () => 1),
}));

jest.mock('database', () => ({
  getAppState: () => ({ modelIdInUse: 0, conversationIdInUse: 5 }),
  subscribeAppState: () => () => {},
  DEFAULT_ASSISTANT_CONFIG: { thinking: true },
}));

// Synthesis and the playback envelope are stubbed so a test can assert that the
// TTS engine was never asked to work, rather than feed it real WAV bytes.
jest.mock('helpers', () => ({
  ...jest.requireActual('helpers'),
  synthesizeSpeech: jest.fn(async () => Uint8Array.from([1, 2, 3])),
  wavToEnvelope: jest.fn(() => new Float32Array(1)),
}));

const mockPlayer = {
  play: jest.fn(),
  pause: jest.fn(),
  replace: jest.fn(),
  playing: false,
};
const mockStream = {
  start: jest.fn(async () => {}),
  stop: jest.fn(),
};
// The audio session's switch back to playback is the last thing stopAndAnswer
// awaits before handing the turn over to runTurn, so holding it open is how a
// test lands the drawer closing in that gap.
let mockHoldReleaseMode = false;
let mockReleaseMode: (() => void) | undefined;

jest.mock('expo-audio', () => ({
  useAudioPlayer: () => mockPlayer,
  useAudioPlayerStatus: () => ({ playing: false, didJustFinish: false }),
  useAudioStream: () => ({ stream: mockStream, isStreaming: false }),
  requestRecordingPermissionsAsync: jest.fn(async () => ({ granted: true })),
  setAudioModeAsync: jest.fn(
    async ({ allowsRecording }: { allowsRecording: boolean }) => {
      if (allowsRecording || !mockHoldReleaseMode) {
        return;
      }
      await new Promise<void>(resolve => {
        mockReleaseMode = resolve;
      });
    },
  ),
}));

const mockSynthesizeSpeech = synthesizeSpeech as jest.Mock;
const mockInsertMessage = insertMessage as jest.Mock;
const mockNotifyConversationSync = notifyConversationSync as jest.Mock;

// Stable across renders, the way the screen's useVoiceLevels controller is: the
// turn's callbacks close over it.
const level = { value: 0 };
const voiceLevels = {
  levels: { level, low: level, high: level, active: level },
  feedPcm: jest.fn(),
  listen: jest.fn(),
  speak: jest.fn(),
  rest: jest.fn(),
};

// A generation the test can hold open, so the screen can close mid-answer.
const heldGeneration = () => {
  let release: () => void = () => undefined;
  const held = new Promise<void>(resolve => {
    release = resolve;
  });

  mockChat.ask.mockImplementation(() =>
    (async function* () {
      yield 'partial';
      await held;
      yield ' never heard';
    })(),
  );

  return () => release();
};

const renderConversation = async () => {
  const view = await renderHook(
    ({ active }: { active: boolean }) =>
      useVoiceConversation({ voiceLevels: voiceLevels as never, active }),
    { initialProps: { active: true } },
  );

  return {
    ...view,
    // The drawer closing: the screen stays mounted, `active` goes false.
    close: () => act(() => view.rerender({ active: false })),
  };
};

// Tap the mic, then tap it again to end the question — the turn then runs on
// its own from transcription to playback.
const startListening = async (result: { current: { toggle: () => void } }) => {
  await act(async () => result.current.toggle());
};
const stopTalking = async (result: { current: { toggle: () => void } }) => {
  await act(async () => result.current.toggle());
};

beforeEach(() => {
  mockChatThinkOpen = undefined;
  resetRecordingModeForTests();
  mockHoldReleaseMode = false;
  mockReleaseMode = undefined;
  mockChatRef.current = mockChat;
  mockChat.ask.mockReset().mockImplementation(() =>
    (async function* () {
      yield 'an answer';
    })(),
  );
  mockChat.stopGeneration.mockReset();
  mockStt.transcribePcm
    .mockReset()
    .mockImplementation(() => ({ completed: async () => 'what is the time' }));
  mockSpeechService.reset.mockClear();
  mockSpeechService.release.mockClear();
  mockSpeechService.takeSpeechToTranscribe
    .mockReset()
    .mockReturnValue(Int16Array.from([1, 2, 3]));
  mockSynthesizeSpeech.mockClear();
  (log as jest.Mock).mockClear();
  mockInsertMessage.mockReset().mockResolvedValue(1);
  mockNotifyConversationSync.mockClear();
  mockPlayer.play.mockClear();
  mockPlayer.pause.mockClear();
  mockStream.start.mockClear();
  mockStream.stop.mockClear();
  Object.values(voiceLevels).forEach(value => {
    if (jest.isMockFunction(value)) {
      value.mockClear();
    }
  });
});

test('a whole turn runs to playback while the screen stays open', async () => {
  const { result } = await renderConversation();

  await startListening(result);
  expect(result.current.status).toBe('listening');

  await stopTalking(result);

  // The baseline the tests below are the absence of: transcribed, answered,
  // synthesized, spoken.
  expect(mockStt.transcribePcm).toHaveBeenCalled();
  expect(mockChat.ask).toHaveBeenCalledWith('what is the time');
  expect(mockSynthesizeSpeech).toHaveBeenCalled();
  expect(mockPlayer.play).toHaveBeenCalled();
  expect(result.current.status).toBe('speaking');
  // Filed under the conversation in use when the turn began, which it didn't
  // create: the chat root only refreshes it if it's still the one showing.
  expect(mockNotifyConversationSync).toHaveBeenCalledWith({
    conversationId: 5,
    modelId: 0,
    created: false,
  });
});

test('closing the screen mid-answer stops the generation and never speaks it', async () => {
  const finishGeneration = heldGeneration();
  const { result, close } = await renderConversation();

  await startListening(result);
  await stopTalking(result);
  expect(result.current.status).toBe('thinking');

  await close();

  // Dropping out of the token loop only closes the iterator; the native worker
  // keeps going to the end of the answer unless it is told to stop.
  expect(mockChat.stopGeneration).toHaveBeenCalled();

  await act(async () => {
    finishGeneration();
  });

  expect(mockSynthesizeSpeech).not.toHaveBeenCalled();
  expect(mockPlayer.play).not.toHaveBeenCalled();
  expect(result.current.status).toBe('idle');

  // The question and whatever the model produced are already in the shared
  // chat's history, so the abandoned turn is still written — with a "stopped"
  // note, like the typed path.
  const roles = mockInsertMessage.mock.calls.map(([m]) => m.role);
  expect(roles).toEqual(['user', 'assistant', 'system']);
});

test('a turn whose conversation was deleted mid-answer stops writing it', async () => {
  // Delete chat can land anywhere in a turn — it runs for seconds across
  // transcribe, generate, synthesize and play. insertMessage guards itself on
  // the parent row, so a deleted conversation makes the write a no-op instead
  // of raising `FOREIGN KEY constraint failed` out of persistTurn.
  mockInsertMessage.mockResolvedValue(undefined);

  const { result } = await renderConversation();

  await startListening(result);
  await stopTalking(result);

  // The question is attempted — that attempt is what discovers the row is gone
  // — and the rest of the turn is dropped rather than half-written.
  const roles = mockInsertMessage.mock.calls.map(([m]) => m.role);
  expect(roles).toEqual(['user']);
  // And nothing is announced to the chat root, which has no rows to show.
  expect(mockNotifyConversationSync).not.toHaveBeenCalled();
});

test('closing the screen while transcribing never asks the model', async () => {
  // Transcription has no cancel, so the call in flight lands either way; what
  // must not happen is a turn continuing past it.
  let finishTranscription: (text: string) => void = () => undefined;
  mockStt.transcribePcm.mockImplementation(() => ({
    completed: () =>
      new Promise<string>(resolve => {
        finishTranscription = resolve;
      }),
  }));

  const { result, close } = await renderConversation();

  await startListening(result);
  await stopTalking(result);
  expect(result.current.status).toBe('transcribing');

  await close();

  await act(async () => {
    finishTranscription('what is the time');
  });

  expect(mockChat.ask).not.toHaveBeenCalled();
  expect(mockSynthesizeSpeech).not.toHaveBeenCalled();
  expect(result.current.status).toBe('idle');
});

test('a turn handed over after the screen closed starts no work at all', async () => {
  // stopAndAnswer waits for the audio session before running the turn; closing
  // the screen inside that wait leaves a turn about to start on a screen that
  // is already gone.
  mockHoldReleaseMode = true;

  const { result, close } = await renderConversation();

  await startListening(result);

  // Tapping stop parks on the held session rather than handing over.
  await act(async () => {
    result.current.toggle();
  });
  expect(mockStt.transcribePcm).not.toHaveBeenCalled();

  await close();

  await act(async () => {
    mockReleaseMode?.();
  });

  // The turn reached runTurn on a closed screen: nothing was transcribed, asked
  // or synthesized, and none of it can be called off once started.
  expect(mockStt.transcribePcm).not.toHaveBeenCalled();
  expect(mockChat.ask).not.toHaveBeenCalled();
  expect(mockSynthesizeSpeech).not.toHaveBeenCalled();
  expect(result.current.status).toBe('idle');
});

test('closing the screen mid-question releases the microphone', async () => {
  const { result, close } = await renderConversation();

  await startListening(result);
  expect(result.current.status).toBe('listening');

  await close();

  expect(mockStream.stop).toHaveBeenCalled();
  expect(mockSpeechService.release).toHaveBeenCalled();
  expect(voiceLevels.rest).toHaveBeenCalled();
  expect(result.current.status).toBe('idle');
});

test('closing the screen mid-playback stops the audio', async () => {
  const { result, close } = await renderConversation();

  await startListening(result);
  await stopTalking(result);
  expect(result.current.status).toBe('speaking');

  await close();

  expect(mockPlayer.pause).toHaveBeenCalled();
  expect(result.current.status).toBe('idle');
});

test('writes back a swallowed opening delimiter, and never speaks the reasoning', async () => {
  // The voice loop has no thinking block to show, but it does hand the answer
  // to the TTS engine — so a model whose template spent the opening delimiter
  // in the prompt would otherwise read its whole chain of thought aloud.
  mockChatThinkOpen = implicitThinkOpen(
    { family: 'MiniCPM5', parameterCountBillions: 2 } as Model,
    true,
  );
  mockChat.ask.mockImplementation(() =>
    (async function* () {
      yield 'weighing it up';
      yield '</think>';
      yield 'The answer.';
    })(),
  );

  const { result } = await renderConversation();
  await startListening(result);
  await stopTalking(result);

  const assistant = mockInsertMessage.mock.calls
    .map(([message]) => message)
    .find(message => message.role === 'assistant');

  // Stored like a typed turn: a well-formed block, not a stray terminator.
  expect(assistant.content).toBe('<think>weighing it up</think>The answer.');
  expect(mockSynthesizeSpeech.mock.calls[0]).toContain('The answer.');
});

const nobodyWhoError = (detail: string) =>
  new Error(`NobodyWhoError.Error: ${detail}`);

test.each([
  {
    message: 'screens.chat.generation.contextTooSmall',
    error: nobodyWhoError('code: nobodywho::input_exceeds_context'),
    capture: false,
  },
  {
    message: 'screens.chat.generation.rateLimited',
    error: new ChatEngineError('rateLimited', 'busy'),
    capture: false,
  },
  {
    message: 'screens.chat.generation.failed',
    error: nobodyWhoError('decode failed'),
    capture: true,
  },
])('a failed turn saves $message', async ({ message, error, capture }) => {
  mockChat.ask.mockRejectedValue(error);

  const { result } = await renderConversation();
  await startListening(result);
  await stopTalking(result);

  expect(
    mockInsertMessage.mock.calls.map(([m]) => [m.role, m.content]),
  ).toEqual([
    ['user', 'what is the time'],
    ['system', message],
  ]);
  expect(log).toHaveBeenCalledWith('useVoiceConversation generate', error, {
    capture,
  });
  expect(result.current.status).toBe('error');
});

test('a turn failing because the chat was released saves the stopped message', async () => {
  mockChat.ask.mockImplementation(async () => {
    mockChatRef.current = undefined;
    throw nobodyWhoError('worker gone');
  });

  const { result } = await renderConversation();
  await startListening(result);
  await stopTalking(result);

  expect(mockInsertMessage).toHaveBeenLastCalledWith(
    expect.objectContaining({
      role: 'system',
      content: 'screens.chat.generation.stopped',
    }),
  );
});
