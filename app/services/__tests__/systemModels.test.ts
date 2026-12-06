import { AppState, AppStateStatus } from 'react-native';
import { APPLE_FOUNDATION_MODEL_ID, ModelPipeline, ModelSlot } from 'types';

import {
  BONSAI_4B_MODEL_ID,
  getAvailableSystemModel,
  getSystemModelStates,
  isModelUsable,
  refreshSystemModels,
  selectSystemModelIfSlotFree,
  subscribeSystemModelStates,
  switchFromBonsai4bOnce,
  syncSystemModels,
  systemModelStatus,
  watchSystemModels,
} from '../systemModels';
import { appleSystemModelAvailability } from '../ai/apple/appleSystemModel';

const mockGetAppleModelInfo = jest.fn();
jest.mock('../ai/apple/nativeAppleLLM', () => ({
  getAppleModelInfo: (...args: unknown[]) => mockGetAppleModelInfo(...args),
}));

const mockGetAppleModelVariant = jest.fn();
jest.mock('../ai/apple/appleModelVariant', () => ({
  ...jest.requireActual('../ai/apple/appleModelVariant'),
  getAppleModelVariant: () => mockGetAppleModelVariant(),
}));

const mockInsertModel = jest.fn();
const mockGetModelDownloads = jest.fn();
const mockGetAllModels = jest.fn();
const mockGetConversationById = jest.fn();
jest.mock('repositories', () => ({
  getAllModels: () => mockGetAllModels(),
  getConversationById: (...args: unknown[]) => mockGetConversationById(...args),
  insertModel: (...args: unknown[]) => mockInsertModel(...args),
  getModelDownloads: () => mockGetModelDownloads(),
}));

let mockModelIdInUse: number | undefined;
let mockConversationIdInUse: number | undefined;
let mockSwitchedFromBonsai4b: boolean | undefined;
const mockSetAppState = jest.fn();
jest.mock('database', () => ({
  getAppState: () => ({
    modelIdInUse: mockModelIdInUse,
    conversationIdInUse: mockConversationIdInUse,
    switchedFromBonsai4b: mockSwitchedFromBonsai4b,
  }),
  setAppState: (...args: unknown[]) => mockSetAppState(...args),
}));

const mockSelectModelIfSlotFree = jest.fn();
const mockReleaseSlots = jest.fn();
const mockSelectModel = jest.fn();
jest.mock('../modelSelection', () => ({
  selectModel: (...args: unknown[]) => mockSelectModel(...args),
  selectModelIfSlotFree: (...args: unknown[]) =>
    mockSelectModelIfSlotFree(...args),
  releaseSlots: (...args: unknown[]) => mockReleaseSlots(...args),
}));

const info = (availability: string) => ({
  availability,
  supportsLocale: true,
  supportedLanguages: ['en', 'fr'],
  supportsReasoning: false,
  contextSize: 4096,
});

beforeEach(() => {
  jest.clearAllMocks();
  mockModelIdInUse = undefined;
  mockConversationIdInUse = undefined;
  mockGetConversationById.mockResolvedValue(undefined);
  mockSwitchedFromBonsai4b = undefined;
  mockGetAllModels.mockResolvedValue([]);
  mockSelectModel.mockResolvedValue(true);
  mockInsertModel.mockResolvedValue(undefined);
  mockGetModelDownloads.mockResolvedValue([]);
  mockSelectModelIfSlotFree.mockResolvedValue(true);
  mockGetAppleModelVariant.mockResolvedValue({
    id: 'coreAdvanced3',
    displayName: 'Core Advanced',
  });
});

describe('syncSystemModels', () => {
  test('a usable Apple model gets its row and is reported, without taking the slot yet', async () => {
    mockGetAppleModelInfo.mockResolvedValue(info('available'));

    await expect(syncSystemModels()).resolves.toBe(true);

    const model = mockInsertModel.mock.calls[0][0];
    expect(model).toMatchObject({
      id: APPLE_FOUNDATION_MODEL_ID,
      pipeline: ModelPipeline.textGeneration,
      parts: [],
      // The variant the OS reports: AFM 3 Core Advanced.
      parameterCountBillions: 20,
      toolCalling: true,
      languages: ['en', 'fr'],
    });
    expect(getAvailableSystemModel()).toEqual(model);
    // Onboarding decides first; see selectSystemModelIfSlotFree.
    expect(mockSelectModelIfSlotFree).not.toHaveBeenCalled();
  });

  test('the 3B model gets no tools', async () => {
    mockGetAppleModelInfo.mockResolvedValue(info('available'));
    mockGetAppleModelVariant.mockResolvedValue({
      id: 'core3',
      displayName: 'Core',
    });

    await syncSystemModels();

    expect(mockInsertModel.mock.calls[0][0]).toMatchObject({
      parameterCountBillions: 3,
      toolCalling: false,
      tags: [],
    });
  });

  test('takes images where the OS says the model does (iOS 27)', async () => {
    mockGetAppleModelInfo.mockResolvedValue({
      ...info('available'),
      supportsImagePrompts: true,
    });

    await syncSystemModels();

    expect(mockInsertModel.mock.calls[0][0]).toMatchObject({
      id: APPLE_FOUNDATION_MODEL_ID,
      pipeline: ModelPipeline.imageTextToText,
    });
  });

  test('an unusable Apple model lets go of the chat slot it holds, keeping its row', async () => {
    mockGetAppleModelInfo.mockResolvedValue(
      info('appleIntelligenceNotEnabled'),
    );
    mockModelIdInUse = APPLE_FOUNDATION_MODEL_ID;

    await expect(syncSystemModels()).resolves.toBe(false);

    expect(mockReleaseSlots).toHaveBeenCalledWith([ModelSlot.chat]);
    expect(mockInsertModel).not.toHaveBeenCalled();
    expect(getAvailableSystemModel()).toBeUndefined();
  });

  test('an unusable Apple model leaves another chat model alone', async () => {
    mockGetAppleModelInfo.mockResolvedValue(info('deviceNotEligible'));
    mockModelIdInUse = 12;

    await expect(syncSystemModels()).resolves.toBe(false);

    expect(mockReleaseSlots).not.toHaveBeenCalled();
    expect(mockInsertModel).not.toHaveBeenCalled();
  });

  test('a failure never escapes into startup, and keeps what was known', async () => {
    mockGetAppleModelInfo.mockResolvedValue(info('available'));
    await syncSystemModels();
    const model = getAvailableSystemModel();
    mockModelIdInUse = APPLE_FOUNDATION_MODEL_ID;
    mockInsertModel.mockRejectedValue(new Error('db down'));

    await expect(syncSystemModels()).resolves.toBe(true);

    expect(getAvailableSystemModel()).toEqual(model);
    expect(getSystemModelStates()[APPLE_FOUNDATION_MODEL_ID].status).toBe(
      'available',
    );
    expect(mockReleaseSlots).not.toHaveBeenCalled();
  });

  test('a failed check never lets go of the chat slot', async () => {
    mockGetAppleModelInfo.mockResolvedValue(info('modelNotReady'));
    await syncSystemModels();
    mockModelIdInUse = APPLE_FOUNDATION_MODEL_ID;
    mockGetAppleModelInfo.mockRejectedValue(new Error('module gone'));

    await expect(syncSystemModels()).resolves.toBe(false);

    expect(getSystemModelStates()[APPLE_FOUNDATION_MODEL_ID]).toEqual({
      status: 'preparing',
      availability: 'preparing',
    });
    expect(mockReleaseSlots).not.toHaveBeenCalled();
  });

  test('asks the library for the registry key of the model', async () => {
    mockGetAppleModelInfo.mockResolvedValue(info('available'));

    await syncSystemModels();

    expect(mockGetAppleModelInfo).toHaveBeenCalledWith('system');
  });

  test.each([
    ['modelNotReady', 'preparing'],
    ['systemNotReady', 'preparing'],
    ['unknown', 'unknown'],
  ])(
    'an Apple model getting ready (%s) lets go of the chat slot too',
    async (appleAvailability, availability) => {
      mockGetAppleModelInfo.mockResolvedValue(info(appleAvailability));
      mockModelIdInUse = APPLE_FOUNDATION_MODEL_ID;

      await expect(syncSystemModels()).resolves.toBe(false);

      expect(mockReleaseSlots).toHaveBeenCalledWith([ModelSlot.chat]);
      expect(getSystemModelStates()[APPLE_FOUNDATION_MODEL_ID]).toEqual({
        status: 'preparing',
        availability,
      });
    },
  );
});

describe('systemModelStatus', () => {
  test.each([
    ['available', 'available'],
    ['preparing', 'preparing'],
    ['unknown', 'preparing'],
    ['downloadable', 'unavailable'],
    ['turnedOff', 'unavailable'],
    ['deviceNotEligible', 'unavailable'],
    ['unsupportedOS', 'unavailable'],
    ['other', 'unavailable'],
  ] as const)('%s is %s', (availability, status) => {
    expect(systemModelStatus(availability)).toBe(status);
  });
});

describe('appleSystemModelAvailability', () => {
  test.each([
    ['available', 'available'],
    ['modelNotReady', 'preparing'],
    ['systemNotReady', 'preparing'],
    ['unknown', 'unknown'],
    ['appleIntelligenceNotEnabled', 'turnedOff'],
    ['deviceNotEligible', 'deviceNotEligible'],
    ['unsupportedOS', 'unsupportedOS'],
    ['missingEntitlement', 'other'],
  ] as const)('%s reads as %s', (apple, availability) => {
    expect(appleSystemModelAvailability(apple)).toBe(availability);
  });
});

describe('isModelUsable', () => {
  test('a downloaded model always is', () => {
    expect(isModelUsable(7, {})).toBe(true);
  });

  test('a system model only while the OS runs it', () => {
    const id = APPLE_FOUNDATION_MODEL_ID;
    expect(isModelUsable(id, {})).toBe(false);
    expect(
      isModelUsable(id, {
        [id]: { status: 'preparing', availability: 'preparing' },
      }),
    ).toBe(false);
    expect(
      isModelUsable(id, {
        [id]: { status: 'available', availability: 'available' },
      }),
    ).toBe(true);
  });
});

describe('refreshSystemModels', () => {
  test('tells listeners only when a status changed', async () => {
    mockGetAppleModelInfo.mockResolvedValue(info('modelNotReady'));
    await refreshSystemModels();

    const listener = jest.fn();
    const unsubscribe = subscribeSystemModelStates(listener);

    await refreshSystemModels();
    expect(listener).not.toHaveBeenCalled();

    mockGetAppleModelInfo.mockResolvedValue(info('available'));
    await refreshSystemModels();
    expect(listener).toHaveBeenCalledTimes(1);
    expect(getSystemModelStates()[APPLE_FOUNDATION_MODEL_ID].status).toBe(
      'available',
    );

    unsubscribe();
  });

  test('overlapping calls share one run', async () => {
    mockGetAppleModelInfo.mockResolvedValue(info('available'));

    await Promise.all([refreshSystemModels(), refreshSystemModels()]);

    expect(mockGetAppleModelInfo).toHaveBeenCalledTimes(1);
  });
});

describe('watchSystemModels', () => {
  let handler: (state: AppStateStatus) => Promise<void>;
  const remove = jest.fn();

  beforeEach(() => {
    handler = async () => {};
    jest
      .spyOn(AppState, 'addEventListener')
      .mockImplementation((_event, listener) => {
        handler = listener as (state: AppStateStatus) => Promise<void>;
        return { remove } as never;
      });
  });

  test('asks the OS again on every return to the foreground', async () => {
    mockGetAppleModelInfo.mockResolvedValue(info('available'));

    const stop = watchSystemModels({ takeFreeSlot: true });

    await handler('background');
    expect(mockGetAppleModelInfo).not.toHaveBeenCalled();

    await handler('active');
    expect(mockGetAppleModelInfo).toHaveBeenCalled();

    stop();
    expect(remove).toHaveBeenCalled();
  });

  test('a system model that became usable takes an empty chat slot back', async () => {
    mockGetAppleModelInfo.mockResolvedValue(info('available'));

    watchSystemModels({ takeFreeSlot: true });
    await handler('active');

    expect(mockSelectModelIfSlotFree).toHaveBeenCalledWith(
      expect.objectContaining({ id: APPLE_FOUNDATION_MODEL_ID }),
    );
  });

  test('leaves the slot alone while onboarding picks the model', async () => {
    mockGetAppleModelInfo.mockResolvedValue(info('available'));

    watchSystemModels({ takeFreeSlot: false });
    await handler('active');

    expect(mockGetAppleModelInfo).toHaveBeenCalled();
    expect(mockSelectModelIfSlotFree).not.toHaveBeenCalled();
  });

  test('lets go of the chat slot when switched off while away', async () => {
    mockGetAppleModelInfo.mockResolvedValue(
      info('appleIntelligenceNotEnabled'),
    );
    mockModelIdInUse = APPLE_FOUNDATION_MODEL_ID;

    watchSystemModels({ takeFreeSlot: true });
    await handler('active');

    expect(mockReleaseSlots).toHaveBeenCalledWith([ModelSlot.chat]);
  });
});

describe('the conversation open when a system model let go of the slot', () => {
  const dropWhileOpen = async (availability = 'modelNotReady') => {
    mockModelIdInUse = APPLE_FOUNDATION_MODEL_ID;
    mockConversationIdInUse = 7;
    mockGetAppleModelInfo.mockResolvedValue(info(availability));
    await syncSystemModels();
    expect(mockReleaseSlots).toHaveBeenCalledWith([ModelSlot.chat]);
    mockModelIdInUse = undefined;
    mockConversationIdInUse = undefined;
  };

  const comeBack = async () => {
    mockGetAppleModelInfo.mockResolvedValue(info('available'));
    await syncSystemModels();
    return selectSystemModelIfSlotFree();
  };

  test('reopens with the model once it takes the slot back', async () => {
    await dropWhileOpen();
    mockGetConversationById.mockResolvedValue({
      id: 7,
      modelId: APPLE_FOUNDATION_MODEL_ID,
    });

    await expect(comeBack()).resolves.toBe(true);

    expect(mockSetAppState).toHaveBeenCalledWith({
      modelIdInUse: APPLE_FOUNDATION_MODEL_ID,
      conversationIdInUse: 7,
    });
    expect(mockSelectModelIfSlotFree).not.toHaveBeenCalled();
  });

  test('is reopened only once', async () => {
    await dropWhileOpen('appleIntelligenceNotEnabled');
    mockGetConversationById.mockResolvedValue({
      id: 7,
      modelId: APPLE_FOUNDATION_MODEL_ID,
    });
    await comeBack();
    mockSetAppState.mockClear();

    await comeBack();

    expect(mockSetAppState).not.toHaveBeenCalled();
    expect(mockSelectModelIfSlotFree).toHaveBeenCalled();
  });

  test('a deleted conversation falls back to a new chat', async () => {
    await dropWhileOpen();

    await expect(comeBack()).resolves.toBe(true);

    expect(mockSetAppState).not.toHaveBeenCalled();
    expect(mockSelectModelIfSlotFree).toHaveBeenCalledWith(
      expect.objectContaining({ id: APPLE_FOUNDATION_MODEL_ID }),
    );
  });
});

describe('selectSystemModelIfSlotFree', () => {
  const makeAvailable = async () => {
    mockGetAppleModelInfo.mockResolvedValue(info('available'));
    await syncSystemModels();
  };

  test('takes an empty chat slot', async () => {
    await makeAvailable();

    await expect(selectSystemModelIfSlotFree()).resolves.toBe(true);
    expect(mockSelectModelIfSlotFree).toHaveBeenCalledWith(
      expect.objectContaining({ id: APPLE_FOUNDATION_MODEL_ID }),
    );
  });

  test('leaves the slot to a chat model being downloaded', async () => {
    await makeAvailable();
    mockGetModelDownloads.mockResolvedValue([
      { model: { pipeline: ModelPipeline.textGeneration } },
    ]);

    await expect(selectSystemModelIfSlotFree()).resolves.toBe(false);
    expect(mockSelectModelIfSlotFree).not.toHaveBeenCalled();
  });

  test('a voice download does not hold the slot back', async () => {
    await makeAvailable();
    mockGetModelDownloads.mockResolvedValue([
      { model: { pipeline: ModelPipeline.textToSpeech } },
    ]);

    await expect(selectSystemModelIfSlotFree()).resolves.toBe(true);
  });

  test('does nothing when a chat model is already selected', async () => {
    await makeAvailable();
    mockModelIdInUse = 12;

    await expect(selectSystemModelIfSlotFree()).resolves.toBe(false);
    expect(mockSelectModelIfSlotFree).not.toHaveBeenCalled();
  });

  test('does nothing without a usable system model', async () => {
    mockGetAppleModelInfo.mockResolvedValue(info('modelNotReady'));
    await syncSystemModels();

    await expect(selectSystemModelIfSlotFree()).resolves.toBe(false);
    expect(mockSelectModelIfSlotFree).not.toHaveBeenCalled();
  });
});

describe('switchFromBonsai4bOnce', () => {
  const bonsai4b = {
    id: BONSAI_4B_MODEL_ID,
    pipeline: ModelPipeline.textGeneration,
  };
  const qwen = { id: 7, pipeline: ModelPipeline.textGeneration };
  const whisper = { id: 9, pipeline: ModelPipeline.speechToText };
  const appleRow = {
    id: APPLE_FOUNDATION_MODEL_ID,
    pipeline: ModelPipeline.textGeneration,
  };

  beforeEach(async () => {
    mockGetAppleModelInfo.mockResolvedValue(info('available'));
    await syncSystemModels();
    mockModelIdInUse = BONSAI_4B_MODEL_ID;
    mockGetAllModels.mockResolvedValue([appleRow, bonsai4b, whisper]);
  });

  test('moves a Bonsai-4B-only user to the system model, once', async () => {
    await expect(switchFromBonsai4bOnce()).resolves.toBe(true);

    expect(mockSelectModel).toHaveBeenCalledWith(
      expect.objectContaining({ id: APPLE_FOUNDATION_MODEL_ID }),
    );
    expect(mockSetAppState).toHaveBeenCalledWith({
      switchedFromBonsai4b: true,
    });
  });

  test('never again once done: picking Bonsai 4B back sticks', async () => {
    mockSwitchedFromBonsai4b = true;

    await expect(switchFromBonsai4bOnce()).resolves.toBe(false);
    expect(mockSelectModel).not.toHaveBeenCalled();
  });

  test('leaves a user with another downloaded chat model alone', async () => {
    mockGetAllModels.mockResolvedValue([appleRow, bonsai4b, qwen]);

    await expect(switchFromBonsai4bOnce()).resolves.toBe(false);
    expect(mockSelectModel).not.toHaveBeenCalled();
    expect(mockSetAppState).not.toHaveBeenCalled();
  });

  test('only applies while Bonsai 4B is the selected model', async () => {
    mockModelIdInUse = undefined;

    await expect(switchFromBonsai4bOnce()).resolves.toBe(false);
    expect(mockGetAllModels).not.toHaveBeenCalled();
  });

  test('waits for a usable system model, without using up its one go', async () => {
    mockGetAppleModelInfo.mockResolvedValue(
      info('appleIntelligenceNotEnabled'),
    );
    await syncSystemModels();

    await expect(switchFromBonsai4bOnce()).resolves.toBe(false);
    expect(mockSetAppState).not.toHaveBeenCalled();
  });

  test('a failure never escapes into startup', async () => {
    mockGetAllModels.mockRejectedValue(new Error('db down'));

    await expect(switchFromBonsai4bOnce()).resolves.toBe(false);
    expect(mockSetAppState).not.toHaveBeenCalled();
  });
});
