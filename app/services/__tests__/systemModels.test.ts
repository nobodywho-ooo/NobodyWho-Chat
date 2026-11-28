import { APPLE_FOUNDATION_MODEL_ID, ModelPipeline, ModelSlot } from 'types';

import {
  appleFoundationModel,
  getAvailableSystemModel,
  selectSystemModelIfSlotFree,
  syncSystemModels,
} from '../systemModels';

const mockGetAppleModelInfo = jest.fn();
jest.mock('../ai/apple/nativeAppleLLM', () => ({
  getAppleModelInfo: () => mockGetAppleModelInfo(),
}));

const mockGetAppleModelVariant = jest.fn();
jest.mock('../ai/apple/appleModelVariant', () => ({
  ...jest.requireActual('../ai/apple/appleModelVariant'),
  getAppleModelVariant: () => mockGetAppleModelVariant(),
}));

const mockInsertModel = jest.fn();
const mockGetModelById = jest.fn();
const mockGetModelDownloads = jest.fn();
jest.mock('repositories', () => ({
  insertModel: (...args: unknown[]) => mockInsertModel(...args),
  getModelById: (...args: unknown[]) => mockGetModelById(...args),
  getModelDownloads: () => mockGetModelDownloads(),
}));

let mockModelIdInUse: number | undefined;
jest.mock('database', () => ({
  getAppState: () => ({ modelIdInUse: mockModelIdInUse }),
}));

const mockSelectModelIfSlotFree = jest.fn();
const mockReleaseSlots = jest.fn();
jest.mock('../modelSelection', () => ({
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

  test('an unusable Apple model lets go of the chat slot it holds, keeping its row', async () => {
    mockGetAppleModelInfo.mockResolvedValue(
      info('appleIntelligenceNotEnabled'),
    );
    mockModelIdInUse = APPLE_FOUNDATION_MODEL_ID;
    mockGetModelById.mockResolvedValue(
      appleFoundationModel(info('available') as never),
    );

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

  test('a failure never escapes into startup', async () => {
    mockGetAppleModelInfo.mockResolvedValue(info('available'));
    mockInsertModel.mockRejectedValue(new Error('db down'));

    await expect(syncSystemModels()).resolves.toBe(false);
    expect(getAvailableSystemModel()).toBeUndefined();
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
