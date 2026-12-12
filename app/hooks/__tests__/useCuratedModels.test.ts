import { Alert } from 'react-native';
import { act, renderHook, waitFor } from '@testing-library/react-native';

import { getModelById } from 'repositories';
import {
  curatedChatModel,
  checkDiskSpaceForModels,
  CURATED_TEXT_MODELS,
  CURATED_VOICE_ONLY_MODELS,
  CURATED_VOICE_PIPELINE_MODELS,
} from 'helpers';
import { resetModelCatalogueForTests } from 'services';
import { Model, ModelPipeline } from 'types';
import { buildModel } from 'jest/factories/model';

import { useCuratedModels } from '../useCuratedModels';

const mockStartDownload = jest.fn(
  async (_model: unknown, _options?: unknown) => {},
);
const mockStopDownload = jest.fn();
const mockResumeDownload = jest.fn(
  async (_download: unknown, _options?: unknown) => {},
);
const mockWarnNotEnoughSpace = jest.fn();
const mockIsDownloadActive = jest.fn((_modelId: number) => false);
let mockStoredModels: unknown[] = [];
let mockPendingDownloads: unknown[] = [];
let mockIsModelsLoading = false;

jest.mock('../useModelDownloader', () => ({
  isDownloadActive: (modelId: number) => mockIsDownloadActive(modelId),
  useModelDownloader: () => ({
    startDownload: mockStartDownload,
    stopDownload: mockStopDownload,
    warnNotEnoughSpace: mockWarnNotEnoughSpace,
    resumeDownload: mockResumeDownload,
  }),
}));

jest.mock('../useModels', () => ({
  useModels: () => ({ models: mockStoredModels, loading: mockIsModelsLoading }),
}));

jest.mock('../useAppState', () => ({
  useAppState: () => ({}),
}));

jest.mock('../useModelDownloads', () => ({
  useModelDownloads: () => ({
    downloads: mockPendingDownloads,
    loading: false,
  }),
}));

jest.mock('repositories', () => ({
  getModelById: jest.fn(),
}));

// The real catalogue cache, minus the rest of the services barrel.
jest.mock('services', () => jest.requireActual('services/modelCatalogue'));

jest.mock('helpers', () => ({
  ...jest.requireActual('helpers/curatedModels'),
  ...jest.requireActual('helpers/diskSpace'),
  ...jest.requireActual('helpers/modelCatalogue'),
  deviceRamGB: jest.fn(async () => undefined),
  log: jest.fn(),
  checkDiskSpaceForModels: jest.fn(() => ({
    fits: true,
    requiredGB: 2.5,
    availableGB: 64,
  })),
  modelSizeLabel: jest.fn((sizeGB: number) => `${sizeGB} GB`),
}));

const mockGetModelById = getModelById as jest.Mock;
const mockCheckDiskSpaceForModels = checkDiskSpaceForModels as jest.Mock;

const chat = buildModel(1, { tags: ['Great First Pick'] });
const stt = buildModel(2, {
  pipeline: ModelPipeline.speechToText,
  tags: ['Recommended'],
});
const tts = buildModel(3, {
  pipeline: ModelPipeline.textToSpeech,
  tags: ['Recommended'],
});
const vad = buildModel(4, {
  pipeline: ModelPipeline.voiceActivityDetection,
  tags: ['Recommended'],
});

const catalogueOf = (models: Model[]) => ({ models, ramGB: undefined });

const renderLoaded = async () => {
  const hook = await renderHook(() => useCuratedModels());
  await waitFor(() =>
    expect(hook.result.current.availabilityOf(CURATED_TEXT_MODELS).kind).toBe(
      'automatic',
    ),
  );
  return hook;
};

let alertSpy: jest.SpyInstance;

beforeEach(() => {
  jest.clearAllMocks();
  resetModelCatalogueForTests();
  mockStoredModels = [];
  mockPendingDownloads = [];
  mockIsModelsLoading = false;
  alertSpy = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
  globalThis.fetch = jest.fn(async () => ({
    ok: true,
    json: async () => [chat, stt, tts, vad],
  })) as unknown as typeof fetch;
  mockGetModelById.mockImplementation(async (id: number) => buildModel(id));
  // clearAllMocks keeps implementations: undo a test's running downloads.
  mockIsDownloadActive.mockImplementation(() => false);
});

afterEach(() => {
  alertSpy.mockRestore();
});

test('downloads the curated models and reports done', async () => {
  const { result } = await renderLoaded();

  let outcome;
  await act(async () => {
    outcome = await result.current.downloadCurated(
      CURATED_VOICE_PIPELINE_MODELS,
    );
  });

  expect(outcome).toBe('done');
  expect(mockStartDownload.mock.calls.map(([model]) => model)).toEqual([
    chat,
    stt,
    tts,
    vad,
  ]);
  expect(alertSpy).not.toHaveBeenCalled();
  expect(result.current.isDownloading).toBe(false);
});

test('resumes an interrupted curated download along with the missing ones', async () => {
  const sttDownload = { model: stt, partsProgress: [] };
  mockPendingDownloads = [sttDownload];
  const { result } = await renderLoaded();

  let outcome;
  await act(async () => {
    outcome = await result.current.downloadCurated(CURATED_VOICE_ONLY_MODELS);
  });

  expect(outcome).toBe('done');
  expect(mockStartDownload.mock.calls.map(([model]) => model)).toEqual([
    tts,
    vad,
  ]);
  expect(mockResumeDownload).toHaveBeenCalledWith(sttDownload, {
    alertOnFailure: false,
  });
  expect(mockGetModelById.mock.calls.map(([id]) => id)).toEqual([
    tts.id,
    vad.id,
    stt.id,
  ]);
});

test('refuses the whole batch with one alert when it does not fit', async () => {
  mockCheckDiskSpaceForModels.mockReturnValueOnce({
    fits: false,
    requiredGB: 4.5,
    availableGB: 1,
  });
  const { result } = await renderLoaded();

  let outcome;
  await act(async () => {
    outcome = await result.current.downloadCurated(
      CURATED_VOICE_PIPELINE_MODELS,
    );
  });

  expect(outcome).toBe('notEnoughSpace');
  // Nothing else is downloading here (the downloads hook is mocked empty).
  expect(mockCheckDiskSpaceForModels).toHaveBeenCalledWith(
    [chat, stt, tts, vad],
    [],
  );
  expect(mockStartDownload).not.toHaveBeenCalled();
  expect(mockWarnNotEnoughSpace).toHaveBeenCalledTimes(1);
  expect(mockWarnNotEnoughSpace).toHaveBeenCalledWith([chat, stt, tts, vad], {
    fits: false,
    requiredGB: 4.5,
    availableGB: 1,
  });
  expect(alertSpy).not.toHaveBeenCalled();
});

test('alerts on failure and keeps the failed downloads to resume', async () => {
  // stt never made it to the database; the others did.
  mockGetModelById.mockImplementation(async (id: number) =>
    id === stt.id ? undefined : buildModel(id),
  );
  const { result } = await renderLoaded();

  let outcome;
  await act(async () => {
    outcome = await result.current.downloadCurated(
      CURATED_VOICE_PIPELINE_MODELS,
    );
  });

  expect(outcome).toBe('failed');
  // Interrupted, not discarded: the progress so far is kept for a resume.
  expect(mockStopDownload).not.toHaveBeenCalled();
  expect(alertSpy).toHaveBeenCalledWith(
    'screens.models.downloadFailedTitle',
    'screens.models.downloadFailedMessage',
  );
  expect(result.current.isDownloading).toBe(false);
});

test('reports a failed download the resume picked back up as still in progress', async () => {
  mockGetModelById.mockImplementation(async (id: number) =>
    id === stt.id ? undefined : buildModel(id),
  );
  mockIsDownloadActive.mockImplementation(modelId => modelId === stt.id);
  const { result } = await renderLoaded();

  let outcome;
  await act(async () => {
    outcome = await result.current.downloadCurated(
      CURATED_VOICE_PIPELINE_MODELS,
    );
  });

  expect(outcome).toBe('inProgress');
  expect(mockStopDownload).not.toHaveBeenCalled();
  expect(alertSpy).not.toHaveBeenCalled();
});

test('cleans nothing up when the result cannot be read back', async () => {
  // Some models may have landed: guessing would delete installed files.
  mockGetModelById.mockRejectedValue(new Error('database locked'));
  const { result } = await renderLoaded();

  let outcome;
  await act(async () => {
    outcome = await result.current.downloadCurated(
      CURATED_VOICE_PIPELINE_MODELS,
    );
  });

  expect(outcome).toBe('failed');
  expect(mockStopDownload).not.toHaveBeenCalled();
  expect(result.current.isDownloading).toBe(false);
});

test('leaves it to the user when the catalogue cannot be fetched', async () => {
  globalThis.fetch = jest.fn(async () => {
    throw new TypeError('Network request failed');
  }) as unknown as typeof fetch;
  const { result } = await renderHook(() => useCuratedModels());
  await waitFor(() =>
    expect(result.current.availabilityOf(CURATED_TEXT_MODELS)).toEqual({
      kind: 'manual',
    }),
  );

  let outcome;
  await act(async () => {
    outcome = await result.current.downloadCurated(CURATED_TEXT_MODELS);
  });

  expect(outcome).toBe('failed');
  expect(mockStartDownload).not.toHaveBeenCalled();
  expect(alertSpy).toHaveBeenCalledWith(
    'screens.models.downloadFailedTitle',
    'screens.models.downloadFailedMessage',
  );
  expect(result.current.isDownloading).toBe(false);
});

test('knows no availability until the installed models are known', async () => {
  mockIsModelsLoading = true;
  const { result } = await renderHook(() =>
    useCuratedModels(catalogueOf([chat])),
  );

  expect(result.current.availabilityOf(CURATED_TEXT_MODELS)).toEqual({
    kind: 'loading',
  });
});

test('leaves the failure alert to a caller that opts out', async () => {
  mockGetModelById.mockResolvedValue(undefined);
  const { result } = await renderLoaded();

  let outcome;
  await act(async () => {
    outcome = await result.current.downloadCurated(CURATED_TEXT_MODELS, {
      alertOnFailure: false,
    });
  });

  expect(outcome).toBe('failed');
  expect(alertSpy).not.toHaveBeenCalled();
});

test('a cancelled batch neither alerts nor reports failure', async () => {
  let finishDownload: () => void = () => {};
  mockStartDownload.mockImplementationOnce(
    () => new Promise<void>(resolve => (finishDownload = resolve)),
  );
  mockGetModelById.mockResolvedValue(undefined);
  const { result } = await renderLoaded();

  let pending: Promise<string> = Promise.resolve('');
  await act(() => {
    pending = result.current.downloadCurated(CURATED_TEXT_MODELS);
  });
  await waitFor(() => expect(result.current.isDownloading).toBe(true));

  await act(() => result.current.cancel());
  // A download that hasn't started yet sees the cancel and never starts.
  const [, options] = mockStartDownload.mock.lastCall as [
    unknown,
    { signal: AbortSignal },
  ];
  expect(options.signal.aborted).toBe(true);
  await act(async () => {
    finishDownload();
    expect(await pending).toBe('cancelled');
  });

  expect(alertSpy).not.toHaveBeenCalled();
  expect(result.current.isDownloading).toBe(false);
});

describe('cancel', () => {
  // Starts a batch for the chat model whose download never settles on its own.
  const startBatch = async () => {
    mockStartDownload.mockImplementationOnce(() => new Promise<void>(() => {}));
    const hook = await renderLoaded();
    await act(() => {
      hook.result.current.downloadCurated(CURATED_TEXT_MODELS);
    });
    await waitFor(() => expect(mockStartDownload).toHaveBeenCalled());
    return hook;
  };

  test('stops a target whose download is still running', async () => {
    mockIsDownloadActive.mockImplementation(modelId => modelId === chat.id);
    const { result } = await startBatch();

    await act(async () => result.current.cancel());

    expect(mockStopDownload).toHaveBeenCalledWith(chat);
    expect(mockGetModelById).not.toHaveBeenCalled();
  });

  test('leaves alone a target that just landed, before the installed list shows it', async () => {
    // Not running any more and in the database, though useModels still lags.
    mockGetModelById.mockResolvedValue(chat);
    const { result } = await startBatch();

    await act(async () => result.current.cancel());

    expect(mockGetModelById).toHaveBeenCalledWith(chat.id);
    expect(mockStopDownload).not.toHaveBeenCalled();
  });

  test('cleans up a target that failed and is not installed', async () => {
    mockGetModelById.mockResolvedValue(undefined);
    const { result } = await startBatch();

    await act(async () => result.current.cancel());

    expect(mockStopDownload).toHaveBeenCalledWith(chat);
  });
});

test('reports curated models covered only by a running download as still in progress', async () => {
  mockPendingDownloads = [{ model: chat, partsProgress: [] }];
  mockIsDownloadActive.mockImplementation(modelId => modelId === chat.id);
  const { result } = await renderHook(() =>
    useCuratedModels(catalogueOf([chat])),
  );

  expect(await result.current.downloadCurated(CURATED_TEXT_MODELS)).toBe(
    'inProgress',
  );
  expect(mockStartDownload).not.toHaveBeenCalled();
  expect(mockResumeDownload).not.toHaveBeenCalled();
});

// A failed download (e.g. offline) keeps its row until the next return to the
// app: the sheet's Retry must restart it, not find it "in progress".
test('resumes an interrupted download covering the curated models, and waits for it', async () => {
  const chatDownload = { model: chat, partsProgress: [] };
  mockPendingDownloads = [chatDownload];
  mockGetModelById.mockResolvedValue(undefined);
  let finishResume: () => void = () => {};
  mockResumeDownload.mockImplementationOnce(
    () => new Promise<void>(resolve => (finishResume = resolve)),
  );
  const { result } = await renderHook(() =>
    useCuratedModels(catalogueOf([chat])),
  );

  let pending: Promise<string> = Promise.resolve('');
  await act(() => {
    pending = result.current.downloadCurated(CURATED_TEXT_MODELS, {
      alertOnFailure: false,
    });
  });

  expect(mockResumeDownload).toHaveBeenCalledWith(chatDownload, {
    alertOnFailure: false,
  });
  expect(mockStartDownload).not.toHaveBeenCalled();
  // Nothing new to fit on the disk.
  expect(mockCheckDiskSpaceForModels).not.toHaveBeenCalled();
  expect(result.current.isDownloading).toBe(true);

  // It failed again: the caller gets to offer Retry once more.
  await act(async () => {
    finishResume();
    expect(await pending).toBe('failed');
  });
  expect(result.current.isDownloading).toBe(false);

  mockGetModelById.mockImplementation(async (id: number) => buildModel(id));
  let outcome;
  await act(async () => {
    outcome = await result.current.downloadCurated(CURATED_TEXT_MODELS);
  });

  expect(outcome).toBe('done');
  expect(mockResumeDownload).toHaveBeenCalledTimes(2);
});

test('reports curated models already installed as done', async () => {
  mockStoredModels = [chat];
  const { result } = await renderHook(() =>
    useCuratedModels(catalogueOf([chat])),
  );

  expect(await result.current.downloadCurated(CURATED_TEXT_MODELS)).toBe(
    'done',
  );
});

test('downloads no part of a set it leaves to the user', async () => {
  // No TTS model in the catalogue.
  const { result } = await renderHook(() =>
    useCuratedModels(catalogueOf([chat, stt, vad])),
  );

  expect(result.current.availabilityOf(CURATED_VOICE_PIPELINE_MODELS)).toEqual({
    kind: 'manual',
  });

  let outcome;
  await act(async () => {
    outcome = await result.current.downloadCurated(
      CURATED_VOICE_PIPELINE_MODELS,
    );
  });

  expect(outcome).toBe('failed');
  expect(mockStartDownload).not.toHaveBeenCalled();
});

test('uses a catalogue it is given without fetching one', async () => {
  const { result } = await renderHook(() =>
    useCuratedModels(catalogueOf([chat, stt, tts, vad])),
  );

  expect(result.current.availabilityOf(CURATED_VOICE_PIPELINE_MODELS)).toEqual(
    expect.objectContaining({ models: [chat, stt, tts, vad] }),
  );

  await act(async () => {
    await result.current.downloadCurated(CURATED_TEXT_MODELS);
  });

  expect(mockStartDownload).toHaveBeenCalledWith(chat, {
    alertOnFailure: false,
    signal: expect.any(AbortSignal),
    // The batch already checked room for all of its models.
    skipSpaceCheck: true,
  });
  expect(globalThis.fetch).not.toHaveBeenCalled();
});

// The catalogue tags chat models Recommended too: only one of them may land.
const recommendedChat = buildModel(5, { tags: ['Recommended'] });
const startedModels = () =>
  mockStartDownload.mock.calls.map(([model]) => model);

test('the curated voice models download a single chat model, the Great First Pick', async () => {
  const { result } = await renderHook(() =>
    useCuratedModels(catalogueOf([recommendedChat, chat, stt, tts, vad])),
  );

  expect(result.current.availabilityOf(CURATED_VOICE_PIPELINE_MODELS)).toEqual(
    expect.objectContaining({ models: [chat, stt, tts, vad] }),
  );

  await act(async () => {
    await result.current.downloadCurated(CURATED_VOICE_PIPELINE_MODELS);
  });

  expect(startedModels()).toEqual([chat, stt, tts, vad]);
});

test('a chat model picked by id replaces the Great First Pick', async () => {
  const { result } = await renderHook(() =>
    useCuratedModels(catalogueOf([chat, recommendedChat, stt, tts, vad])),
  );

  await act(async () => {
    await result.current.downloadCurated([
      curatedChatModel(recommendedChat.id),
      ...CURATED_VOICE_ONLY_MODELS,
    ]);
  });

  expect(startedModels()).toEqual([recommendedChat, stt, tts, vad]);
});

test("any chat model covers the default pick, but not the user's own pick", async () => {
  const otherChat = buildModel(9, { tags: ['Recommended'] });
  mockStoredModels = [otherChat];
  const { result } = await renderHook(() =>
    useCuratedModels(catalogueOf([chat, stt, tts, vad])),
  );

  expect(result.current.availabilityOf(CURATED_TEXT_MODELS)).toEqual({
    kind: 'ready',
  });

  let outcome;
  await act(async () => {
    outcome = await result.current.downloadCurated([curatedChatModel(chat.id)]);
  });

  expect(outcome).toBe('done');
  expect(startedModels()).toEqual([chat]);
});
