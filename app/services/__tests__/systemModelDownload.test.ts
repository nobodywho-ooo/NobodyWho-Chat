import { APPLE_FOUNDATION_MODEL_ID, SystemModelAvailability } from 'types';

import {
  downloadSystemModel,
  getSystemModelStates,
  refreshSystemModels,
} from '../systemModels';

// A runtime whose OS leaves the download to the app (as Android's AICore
// does), standing in for the Apple one at the same id.
const mockCheck = jest.fn();
const mockDownload = jest.fn();
jest.mock('../ai/apple/appleSystemModel', () => ({
  appleSystemModelRuntime: {
    check: (...args: unknown[]) => mockCheck(...args),
    download: (...args: unknown[]) => mockDownload(...args),
  },
}));

jest.mock('repositories', () => ({
  getAllModels: jest.fn().mockResolvedValue([]),
  insertModel: jest.fn().mockResolvedValue(undefined),
  getModelDownloads: jest.fn().mockResolvedValue([]),
}));

let mockModelIdInUse: number | undefined;
jest.mock('database', () => ({
  getAppState: () => ({ modelIdInUse: mockModelIdInUse }),
  setAppState: jest.fn(),
}));

const mockSelectModelIfSlotFree = jest.fn();
jest.mock('../modelSelection', () => ({
  selectModel: jest.fn(),
  selectModelIfSlotFree: (...args: unknown[]) =>
    mockSelectModelIfSlotFree(...args),
  releaseSlots: jest.fn(),
}));

const id = APPLE_FOUNDATION_MODEL_ID;
const row = { id, name: 'System model' };

const reports = (...availabilities: SystemModelAvailability[]) => {
  availabilities.forEach(availability =>
    mockCheck.mockResolvedValueOnce({
      availability,
      model: availability === 'available' ? row : undefined,
    }),
  );
};

beforeEach(async () => {
  jest.clearAllMocks();
  mockModelIdInUse = undefined;
  mockSelectModelIfSlotFree.mockResolvedValue(true);
  reports('downloadable');
  await refreshSystemModels();
});

test('downloads it, shows it getting ready meanwhile, then gives it the slot', async () => {
  let finish = () => {};
  mockDownload.mockReturnValue(
    new Promise<void>(resolve => {
      finish = resolve;
    }),
  );
  reports('preparing', 'available');

  const downloaded = downloadSystemModel(id);
  await new Promise(process.nextTick);

  expect(mockDownload).toHaveBeenCalledWith(
    expect.objectContaining({ id, key: 'system' }),
  );
  expect(getSystemModelStates()[id]).toEqual({
    status: 'preparing',
    availability: 'preparing',
  });

  finish();

  await expect(downloaded).resolves.toBe(true);
  expect(getSystemModelStates()[id].status).toBe('available');
  expect(mockSelectModelIfSlotFree).toHaveBeenCalledWith(row);
});

test('does nothing unless the OS says it is downloadable', async () => {
  reports('turnedOff');
  await refreshSystemModels();

  await expect(downloadSystemModel(id)).resolves.toBe(false);
  expect(mockDownload).not.toHaveBeenCalled();
});

test('a failed download leaves it to what the OS says next', async () => {
  mockDownload.mockRejectedValue(new Error('no network'));
  reports('preparing', 'downloadable');

  await expect(downloadSystemModel(id)).resolves.toBe(false);

  expect(getSystemModelStates()[id].availability).toBe('downloadable');
  expect(mockSelectModelIfSlotFree).not.toHaveBeenCalled();
});
