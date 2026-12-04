import { APPLE_FOUNDATION_MODEL_ID, ModelPipeline } from 'types';

import { needsOnboarding } from '../onboarding';

let mockAppState: { modelIdInUse?: number };
jest.mock('database', () => ({
  getAppState: () => mockAppState,
}));

const mockGetAllModels = jest.fn();
const mockGetModelDownloads = jest.fn();
jest.mock('repositories', () => ({
  getAllModels: () => mockGetAllModels(),
  getModelDownloads: () => mockGetModelDownloads(),
}));

let mockSystemStates: Record<number, { status: string; availability: string }> =
  {};
jest.mock('../systemModels', () => ({
  getSystemModelStates: () => mockSystemStates,
}));

const appleRow = {
  id: APPLE_FOUNDATION_MODEL_ID,
  pipeline: ModelPipeline.textGeneration,
};
const qwen = { id: 7, pipeline: ModelPipeline.textGeneration };
const whisper = { id: 9, pipeline: ModelPipeline.speechToText };

beforeEach(() => {
  jest.clearAllMocks();
  mockAppState = {};
  mockSystemStates = {};
  mockGetAllModels.mockResolvedValue([]);
  mockGetModelDownloads.mockResolvedValue([]);
});

describe('with Apple Intelligence available', () => {
  test('never shows: the app starts on the built-in model', async () => {
    mockGetAllModels.mockResolvedValue([appleRow, whisper]);
    await expect(needsOnboarding(true)).resolves.toBe(false);
  });

  test('skips the lookup', async () => {
    await needsOnboarding(true);
    expect(mockGetAllModels).not.toHaveBeenCalled();
  });
});

describe('without Apple Intelligence', () => {
  test('shows whenever no chat model is downloaded', async () => {
    // The row of a built-in model switched off since does not count.
    mockGetAllModels.mockResolvedValue([appleRow, whisper]);

    await expect(needsOnboarding(false)).resolves.toBe(true);
  });

  test('a built-in model getting ready counts: the chat waits for it', async () => {
    mockSystemStates = {
      [APPLE_FOUNDATION_MODEL_ID]: {
        status: 'preparing',
        availability: 'preparing',
      },
    };
    mockGetAllModels.mockResolvedValue([appleRow]);
    await expect(needsOnboarding(false)).resolves.toBe(false);
  });

  test('one the OS could not say anything about does not count', async () => {
    mockSystemStates = {
      [APPLE_FOUNDATION_MODEL_ID]: {
        status: 'preparing',
        availability: 'unknown',
      },
    };
    mockGetAllModels.mockResolvedValue([appleRow]);
    await expect(needsOnboarding(false)).resolves.toBe(true);
  });

  test('a built-in model selected but switched off since does not count', async () => {
    mockAppState = { modelIdInUse: APPLE_FOUNDATION_MODEL_ID };
    mockGetAllModels.mockResolvedValue([appleRow]);
    await expect(needsOnboarding(false)).resolves.toBe(true);
  });
});

describe('with a downloaded chat model', () => {
  test.each([true, false])(
    'never shows (Apple Intelligence available: %s)',
    async available => {
      mockGetAllModels.mockResolvedValue([appleRow, qwen]);
      await expect(needsOnboarding(available)).resolves.toBe(false);
    },
  );

  test('a chat model still downloading counts', async () => {
    mockGetModelDownloads.mockResolvedValue([{ model: qwen }]);
    await expect(needsOnboarding(false)).resolves.toBe(false);
  });

  test('a selected downloaded model skips the lookup', async () => {
    mockAppState = { modelIdInUse: qwen.id };
    await expect(needsOnboarding(false)).resolves.toBe(false);
    expect(mockGetAllModels).not.toHaveBeenCalled();
  });
});

test('a failing lookup does not trap the user in onboarding', async () => {
  mockGetAllModels.mockRejectedValue(new Error('db down'));
  await expect(needsOnboarding(false)).resolves.toBe(false);
});
