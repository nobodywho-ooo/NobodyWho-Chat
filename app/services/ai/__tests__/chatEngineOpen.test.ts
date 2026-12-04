import { buildModel } from 'jest/factories/model';
import { mockChatConstruct } from 'jest/mock/node-modules';
import { APPLE_FOUNDATION_MODEL_ID, ModelPipeline } from 'types';

import { AppleChatEngine } from '../apple/AppleChatEngine';
import { ChatEngineError } from '../chatEngine';
import { CHAT_ENGINE } from '../engines';

const mockNative = { generateStream: jest.fn() };
let mockNativeAvailable = true;
const mockGetAppleModelInfo = jest.fn();

jest.mock('../apple/nativeAppleLLM', () => ({
  ...jest.requireActual('../apple/nativeAppleLLM'),
  nativeAppleLLM: () => (mockNativeAvailable ? mockNative : null),
  getAppleModelInfo: () => mockGetAppleModelInfo(),
}));

const appleModel = buildModel(APPLE_FOUNDATION_MODEL_ID, {
  parts: [],
  pipeline: ModelPipeline.textGeneration,
  toolCalling: true,
});

beforeEach(() => {
  mockNativeAvailable = true;
  mockChatConstruct.mockReset();
  mockGetAppleModelInfo.mockResolvedValue({
    availability: 'available',
    supportsLocale: true,
    supportedLanguages: ['en'],
    supportsReasoning: true,
    contextSize: 8192,
  });
});

test('the Apple model opens an AppleChatEngine without touching nobodywho', async () => {
  const { instance, state } = await CHAT_ENGINE.open(appleModel, {
    systemPrompt: 'Hi',
  });

  expect(instance).toBeInstanceOf(AppleChatEngine);
  expect(mockChatConstruct).not.toHaveBeenCalled();
  expect(state).toEqual({
    chatPipeline: ModelPipeline.textGeneration,
    chatCanThink: true,
    chatThinkOpen: undefined,
  });
  expect((await instance.getStats()).contextSize).toBe(8192);
  expect(await instance.getSystemPrompt()).toBe('Hi');
});

test('an unavailable Apple model fails the load as unavailable', async () => {
  mockGetAppleModelInfo.mockResolvedValue({
    availability: 'appleIntelligenceNotEnabled',
    supportsLocale: false,
    supportedLanguages: [],
    supportsReasoning: false,
  });

  const failure = await CHAT_ENGINE.open(appleModel, {}).catch(error => error);
  expect(failure).toBeInstanceOf(ChatEngineError);
  expect(failure.kind).toBe('unavailable');
});

test('without the native module the Apple model fails the load', async () => {
  mockNativeAvailable = false;

  await expect(CHAT_ENGINE.open(appleModel, {})).rejects.toBeInstanceOf(
    ChatEngineError,
  );
});
