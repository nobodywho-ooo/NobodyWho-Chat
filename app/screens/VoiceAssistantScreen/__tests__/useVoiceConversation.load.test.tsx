import { renderHook, act } from '@testing-library/react-native';

import { useVoiceConversation } from '../hooks/useVoiceConversation';

// First run: the voice tab is opened before any speech model is downloaded, so
// each ensure finds nothing selected and the slots stay NotLoaded. The download
// then selects the models while the tab is still up — they have to load then,
// not only once the tab is left and re-entered.
const mockEnsureVoiceEngine = jest.fn(async () => false);

const mockSlot = {
  ref: { current: undefined },
  create: jest.fn(),
  dispose: jest.fn(),
  borrow: jest.fn(),
};

jest.mock('services', () => ({
  useAiService: () => ({
    slots: { chat: mockSlot, tts: mockSlot, stt: mockSlot, vad: mockSlot },
    chatState: 'notLoaded',
    chatCanThink: false,
    chatThinkOpen: undefined,
    sttState: 'notLoaded',
    ttsState: 'notLoaded',
    vadState: 'notLoaded',
    ttsArchitecture: undefined,
    ensureVoiceEngine: mockEnsureVoiceEngine,
  }),
  AiModelState: {
    NotLoaded: 'notLoaded',
    Loading: 'loading',
    Ready: 'ready',
    Error: 'error',
  },
  subscribeToolInvocations: jest.fn(() => jest.fn()),
  notifyConversationSync: jest.fn(),
  settleConversationDigest: jest.fn(async () => undefined),
  VAD_SAMPLE_RATE: 16000,
}));

let mockAppState: Record<string, number | undefined> = {};

jest.mock('hooks', () => ({
  useAppState: () => mockAppState,
  useSpeechService: () => ({
    enabled: false,
    reset: jest.fn(),
    release: jest.fn(),
    push: jest.fn(() => false),
    takeSpeechToTranscribe: jest.fn(),
  }),
}));

jest.mock('repositories', () => ({
  insertConversation: jest.fn(),
  insertMessage: jest.fn(),
}));

jest.mock('database', () => ({
  getAppState: () => ({}),
  subscribeAppState: () => () => {},
  DEFAULT_ASSISTANT_CONFIG: {},
}));

jest.mock('expo-audio', () => ({
  useAudioPlayer: () => ({ play: jest.fn(), pause: jest.fn() }),
  useAudioPlayerStatus: () => ({ playing: false, didJustFinish: false }),
  useAudioStream: () => ({ stream: { start: jest.fn(), stop: jest.fn() } }),
  requestRecordingPermissionsAsync: jest.fn(async () => ({ granted: true })),
  setAudioModeAsync: jest.fn(async () => {}),
}));

const level = { value: 0 };
const voiceLevels = {
  levels: { level, low: level, high: level, active: level },
  feedPcm: jest.fn(),
  listen: jest.fn(),
  speak: jest.fn(),
  rest: jest.fn(),
};

beforeEach(() => {
  mockAppState = {};
  mockEnsureVoiceEngine.mockClear();
});

it('loads the speech engines once the download selects their models', async () => {
  const view = await renderHook(() =>
    useVoiceConversation({ voiceLevels: voiceLevels as never, active: true }),
  );

  expect(mockEnsureVoiceEngine).toHaveBeenCalledTimes(3);
  mockEnsureVoiceEngine.mockClear();

  mockAppState = { ttsModelIdInUse: 1, sttModelIdInUse: 2, vadModelIdInUse: 3 };
  await act(async () => view.rerender({}));

  expect(mockEnsureVoiceEngine).toHaveBeenCalledWith('tts');
  expect(mockEnsureVoiceEngine).toHaveBeenCalledWith('stt');
  expect(mockEnsureVoiceEngine).toHaveBeenCalledWith('vad');
});
