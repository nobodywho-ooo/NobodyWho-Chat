import { mockGetTotalMemory } from 'jest/mock/node-modules';
import { buildModel } from 'jest/factories/model';

import {
  MULTIMODAL_CONTEXT_FALLBACK,
  filterModelsByDeviceMemory,
  fitsInDeviceMemory,
  modelRequiredMemoryGB,
  multimodalContextSize,
} from '../deviceMemory';

const part = (type: string, sizeGB: number) => ({
  url: `https://example.com/${type}.gguf`,
  fileName: `${type}.gguf`,
  type,
  path: '',
  sizeGB,
});

const GB = 1024 ** 3;

beforeEach(() => {
  // 8 GB total on iOS.
  mockGetTotalMemory.mockResolvedValue(8 * GB);
});

describe('modelRequiredMemoryGB', () => {
  test('sums every part size, ignoring Model.sizeGB', () => {
    const model = buildModel(1, {
      sizeGB: 99,
      parts: [part('chat-model', 3), part('chat-model', 1)],
    });
    expect(modelRequiredMemoryGB(model)).toBe(4);
  });

  test('counts the projection model size twice', () => {
    const model = buildModel(1, {
      parts: [part('chat-model', 3), part('projection-model', 1)],
    });
    expect(modelRequiredMemoryGB(model)).toBe(5);
  });

  test('is 0 for a model with no parts', () => {
    expect(modelRequiredMemoryGB(buildModel(1, { parts: [] }))).toBe(0);
  });
});

describe('filterModelsByDeviceMemory', () => {
  // 8 GB - 2 GB for the OS -> 6 GB usable.
  test('keeps models that fit in usable memory and drops the rest', async () => {
    const fits = buildModel(1, { parts: [part('chat-model', 5.5)] });
    const tooBig = buildModel(2, { parts: [part('chat-model', 6.5)] });
    // 2 + 1*2, plus 2 for the vision micro-batch = 6 GB, exactly the usable
    // budget -> kept.
    const fitsWithProjection = buildModel(3, {
      parts: [part('chat-model', 2), part('projection-model', 1)],
    });

    const result = await filterModelsByDeviceMemory([
      fits,
      tooBig,
      fitsWithProjection,
    ]);

    expect(result.map(model => model.id)).toEqual([1, 3]);
  });

  test('returns every model when total memory cannot be read', async () => {
    mockGetTotalMemory.mockRejectedValue(new Error('unavailable'));
    const models = [
      buildModel(1, { parts: [part('chat-model', 99)] }),
      buildModel(2, { parts: [part('chat-model', 99)] }),
    ];

    const result = await filterModelsByDeviceMemory(models);

    expect(result).toEqual(models);
  });

  // react-native-device-info resolves to -1 rather than rejecting when the
  // platform can't answer. Read as a size it makes every budget negative, so
  // the whole catalogue filtered itself out and the Models screen came up empty
  // with nothing to explain why.
  test.each([-1, 0, NaN, Infinity])(
    'returns every model when total memory reads as %p',
    async bytes => {
      mockGetTotalMemory.mockResolvedValue(bytes);
      const models = [
        buildModel(1, { parts: [part('chat-model', 1)] }),
        buildModel(2, { parts: [part('chat-model', 2)] }),
      ];

      const result = await filterModelsByDeviceMemory(models);

      expect(result).toEqual(models);
    },
  );
});

describe('fitsInDeviceMemory', () => {
  // 8 GB - 2 GB for the OS -> 6 GB usable.
  const RAM_GB = 8;

  test('counts the models held together, not each on its own', () => {
    const chat = buildModel(1, { parts: [part('chat-model', 4)] });
    const voice = buildModel(2, { parts: [part('tts-file', 1.5)] });
    const moreVoice = buildModel(3, { parts: [part('stt-file', 1)] });

    expect(fitsInDeviceMemory([chat, voice], RAM_GB)).toBe(true);
    expect(fitsInDeviceMemory([chat, voice, moreVoice], RAM_GB)).toBe(false);
  });

  test('leaves a vision model room for its larger micro-batch', () => {
    // Gemma 4 E2B vision: 2.5 + 1*2 + 2.5 = 7 GB.
    const gemmaVision = buildModel(1, {
      parts: [part('chat-model', 2.5), part('projection-model', 1)],
    });
    // Qwen3.5 0.8B vision: 0.5 + 0.2*2 + 0.5 = 1.4 GB.
    const qwenVision = buildModel(2, {
      parts: [part('chat-model', 0.5), part('projection-model', 0.2)],
    });

    // iPhone 15 Pro: 7.4 - 2 = 5.4 GB usable.
    expect(fitsInDeviceMemory([gemmaVision], 7.4)).toBe(false);
    expect(fitsInDeviceMemory([qwenVision], 7.4)).toBe(true);
    // A 12 GB iPhone: 11.1 - 2 = 9.1 GB usable.
    expect(fitsInDeviceMemory([gemmaVision], 11.1)).toBe(true);
    // A 4 GB iPhone: 3.6 - 2 = 1.6 GB usable.
    expect(fitsInDeviceMemory([qwenVision], 3.6)).toBe(true);
  });

  test('takes the models to fit when the device RAM is unknown', () => {
    const huge = buildModel(1, { parts: [part('chat-model', 99)] });

    expect(fitsInDeviceMemory([huge], undefined)).toBe(true);
  });
});

describe('multimodalContextSize', () => {
  // The pair the tiers were measured against: 0.5 GB of weights plus a 0.2 GB
  // projector, which counts double while loaded — 0.9 GB in this accounting.
  const visionModel = buildModel(1, {
    parts: [part('chat-model', 0.5), part('projection-model', 0.2)],
  });

  test('gives a 6 GB device the size measured safe on one', async () => {
    // iPhone 13 Pro: 6 - 2 - 0.9 = 3.1 GB free. 3072 died mid-answer there, so
    // this tier must not reach it.
    mockGetTotalMemory.mockResolvedValue(6 * GB);
    expect(await multimodalContextSize(visionModel)).toBe(2048);
  });

  test('opens up on an 8 GB device, where a wide context was measured fine', async () => {
    // iPhone 15 Pro: 8 - 2 - 0.9 = 5.1 GB free.
    mockGetTotalMemory.mockResolvedValue(8 * GB);
    expect(await multimodalContextSize(visionModel)).toBe(6144);
  });

  test('a bigger model on the same device gets a smaller context', async () => {
    // The budget is what is left after the weights, not the device total: on
    // the same 8 GB phone that gives the small pair 6144, a 2 GB vision model
    // (1.5 + 0.25x2) leaves 4 GB and drops out of the top tier.
    const heavy = buildModel(2, {
      parts: [part('chat-model', 1.5), part('projection-model', 0.25)],
    });
    mockGetTotalMemory.mockResolvedValue(8 * GB);

    expect(await multimodalContextSize(heavy)).toBe(2048);
  });

  test('falls to the floor when almost nothing is left', async () => {
    mockGetTotalMemory.mockResolvedValue(4 * GB);
    expect(await multimodalContextSize(visionModel)).toBe(1536);
  });

  test('falls back to the smallest measured-good size when memory cannot be read', async () => {
    mockGetTotalMemory.mockRejectedValue(new Error('unavailable'));
    expect(await multimodalContextSize(visionModel)).toBe(
      MULTIMODAL_CONTEXT_FALLBACK,
    );
  });

  // The -1 sentinel is "unknown", not "a tiny device": it has to reach the same
  // fallback a rejection does, rather than being budgeted with as a real size.
  test.each([-1, 0, NaN])(
    'falls back to the same size when total memory reads as %p',
    async bytes => {
      mockGetTotalMemory.mockResolvedValue(bytes);
      expect(await multimodalContextSize(visionModel)).toBe(
        MULTIMODAL_CONTEXT_FALLBACK,
      );
    },
  );
});

describe('on Android', () => {
  // OS_RESERVED_GB is read from the platform when the module loads.
  const loadAndroid = (): typeof import('../deviceMemory') => {
    let deviceMemory!: typeof import('../deviceMemory');
    jest.isolateModules(() => {
      jest.doMock('../platform', () => ({ isIOS: false }));
      deviceMemory = require('../deviceMemory');
    });
    return deviceMemory;
  };

  // An "8 GB" phone reports ~7.4 GB; the missing 0.6 GB is the kernel's and
  // no app can use it: 7.4 - 3 for the OS = 4.4 GB, not the 5 GB the marketed
  // 8 GB would give.
  test('budgets against the reported total, not the marketed RAM', async () => {
    mockGetTotalMemory.mockResolvedValue(7.4 * GB);
    const { filterModelsByDeviceMemory: filter } = loadAndroid();
    const fits = buildModel(1, { parts: [part('chat-model', 4.2)] });
    const fitsOnlyMarketed = buildModel(2, {
      parts: [part('chat-model', 4.6)],
    });

    const result = await filter([fits, fitsOnlyMarketed]);

    expect(result.map(model => model.id)).toEqual([1]);
  });
});
