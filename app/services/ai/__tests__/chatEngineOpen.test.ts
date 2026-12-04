import { buildModel } from 'jest/factories/model';
import { mockChatConstruct, mockFromPath } from 'jest/mock/node-modules';
import { AGENTIC_TAG } from 'helpers';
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

describe('nobodywho tool switch', () => {
  const model = buildModel(1, {
    pipeline: ModelPipeline.textGeneration,
    toolCalling: true,
    tags: [AGENTIC_TAG],
    parts: [
      {
        url: 'https://example.com/model.gguf',
        fileName: 'model.gguf',
        type: 'chat-model',
        path: '/models/model.gguf',
        sizeGB: 1,
      },
    ],
  });

  const nobodyWhoChat = () => {
    const chat = { destroy: jest.fn(), setTools: jest.fn(async () => {}) };
    mockFromPath.mockResolvedValue(chat);
    return chat;
  };

  test('withholds the tools it was opened with and offers them again', async () => {
    const chat = nobodyWhoChat();

    const { instance } = await CHAT_ENGINE.open(model, {});
    const tools = mockChatConstruct.mock.calls[0][0].tools;
    expect(tools.length).toBeGreaterThan(0);

    await instance.setToolsEnabled(false);
    await instance.setToolsEnabled(false);
    expect(chat.setTools).toHaveBeenCalledTimes(1);
    expect(chat.setTools).toHaveBeenLastCalledWith([]);

    await instance.setToolsEnabled(true);
    expect(chat.setTools).toHaveBeenCalledTimes(2);
    expect(chat.setTools).toHaveBeenLastCalledWith(tools);
  });

  test('a chat opened without tools has none to offer', async () => {
    const chat = nobodyWhoChat();

    const { instance } = await CHAT_ENGINE.open(model, { toolCalling: false });
    expect(mockChatConstruct.mock.calls[0][0].tools).toBeUndefined();

    await instance.setToolsEnabled(true);
    await instance.setToolsEnabled(false);
    expect(chat.setTools).not.toHaveBeenCalled();
  });
});
