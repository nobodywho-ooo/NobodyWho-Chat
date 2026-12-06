import { getAppleModelInfo } from '../apple/nativeAppleLLM';

const mockGetModelInfo = jest.fn();
jest.mock('@react-native-ai/apple/src/NativeAppleLLM', () => ({
  __esModule: true,
  default: { getModelInfo: (...args: unknown[]) => mockGetModelInfo(...args) },
}));

jest.mock('helpers', () => ({ log: jest.fn() }));

beforeEach(() => {
  mockGetModelInfo.mockReset();
});

test('reports what the OS says about the model', async () => {
  mockGetModelInfo.mockResolvedValue({
    availability: 'modelNotReady',
    supportedLanguages: ['en'],
    contextSize: 4096,
  });

  await expect(getAppleModelInfo()).resolves.toEqual({
    availability: 'modelNotReady',
    supportsLocale: false,
    supportedLanguages: ['en'],
    supportsReasoning: false,
    supportsTokenCounting: false,
    supportsImagePrompts: false,
    contextSize: 4096,
  });
});

test('passes on image prompt support (iOS 27)', async () => {
  mockGetModelInfo.mockResolvedValue({
    availability: 'available',
    supportsImagePrompts: true,
  });

  await expect(getAppleModelInfo()).resolves.toMatchObject({
    supportsImagePrompts: true,
  });
});

test('an OS before Foundation Models is an answer: unsupported', async () => {
  mockGetModelInfo.mockRejectedValue(
    Object.assign(new Error('too old'), { code: 'UNSUPPORTED_OS' }),
  );

  await expect(getAppleModelInfo()).resolves.toMatchObject({
    availability: 'unsupportedOS',
  });
});

test('any other failure is thrown, not reported as an unavailable model', async () => {
  const failure = new Error('bridge down');
  mockGetModelInfo.mockRejectedValue(failure);

  await expect(getAppleModelInfo()).rejects.toBe(failure);
});
