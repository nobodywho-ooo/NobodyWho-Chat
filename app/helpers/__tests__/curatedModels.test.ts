import { buildModel } from 'jest/factories/model';
import { ModelPipeline } from 'types';

import {
  curatedChatModel,
  curatedOnboardingModels,
  CURATED_VOICE_ONLY_MODELS,
  CURATED_VOICE_PIPELINE_MODELS,
  ModelInventory,
  ModelSetup,
  onboardingChatModel,
  curatedAvailability,
} from '../curatedModels';

const part = (sizeGB: number) => ({
  url: 'https://example.com/model.gguf',
  fileName: 'model.gguf',
  type: 'chat-model',
  path: '',
  sizeGB,
});

const chat = buildModel(1, { tags: ['Great First Pick'], parts: [part(1)] });
const stt = buildModel(2, {
  pipeline: ModelPipeline.speechToText,
  tags: ['Recommended'],
  parts: [part(0.5)],
});
const tts = buildModel(3, {
  pipeline: ModelPipeline.textToSpeech,
  tags: ['Recommended'],
  parts: [part(0.5)],
});
const vad = buildModel(4, {
  pipeline: ModelPipeline.voiceActivityDetection,
  tags: ['Recommended'],
  parts: [part(0.5)],
});

// 8 GB on iOS leaves 6 GB once the OS has its share.
const inventory = (
  overrides: Partial<ModelInventory> = {},
): ModelInventory => ({
  installed: [],
  downloads: [],
  inUseIds: [],
  catalogue: { models: [chat, stt, tts, vad], ramGB: 8 },
  ...overrides,
});

const downloadOf = (model: typeof chat) => ({ model, partsProgress: [] });

describe('curatedAvailability', () => {
  test('downloads every missing model in one go when they fit', () => {
    expect(
      curatedAvailability(CURATED_VOICE_PIPELINE_MODELS, inventory()),
    ).toEqual({
      kind: 'automatic',
      models: [chat, stt, tts, vad],
      sizeGB: 2.5,
      pending: [],
    });
  });

  test('is ready once everything is installed', () => {
    expect(
      curatedAvailability(
        CURATED_VOICE_PIPELINE_MODELS,
        inventory({ installed: [chat, stt, tts, vad] }),
      ),
    ).toEqual({ kind: 'ready' });
  });

  test('follows the downloads covering what is not installed', () => {
    const sttDownload = downloadOf(stt);

    expect(
      curatedAvailability(
        CURATED_VOICE_PIPELINE_MODELS,
        inventory({ installed: [chat, tts, vad], downloads: [sttDownload] }),
      ),
    ).toEqual({ kind: 'inProgress', downloads: [sttDownload] });
  });

  test('downloads only what neither the installed models nor the downloads cover', () => {
    const availability = curatedAvailability(
      CURATED_VOICE_PIPELINE_MODELS,
      inventory({ installed: [chat], downloads: [downloadOf(stt)] }),
    );

    expect(availability).toEqual(
      expect.objectContaining({ models: [tts, vad] }),
    );
  });

  test('leaves it to the user when a model is not in the catalogue', () => {
    expect(
      curatedAvailability(
        CURATED_VOICE_PIPELINE_MODELS,
        inventory({ catalogue: { models: [chat, stt, vad], ramGB: 8 } }),
      ),
    ).toEqual({ kind: 'manual' });
  });

  test('leaves it to the user when the models do not fit together', () => {
    // 2.5 GB for the set, 2 GB usable: each would fit on its own.
    expect(
      curatedAvailability(
        CURATED_VOICE_PIPELINE_MODELS,
        inventory({ catalogue: { models: [chat, stt, tts, vad], ramGB: 4 } }),
      ),
    ).toEqual({ kind: 'manual' });
  });

  test('counts the chat model in use when several are installed', () => {
    const smallChat = buildModel(5, { parts: [part(0.5)] });
    const bigChat = buildModel(6, { parts: [part(5)] });
    const availability = (inUseIds: number[]) =>
      curatedAvailability(
        CURATED_VOICE_PIPELINE_MODELS,
        inventory({ installed: [smallChat, bigChat], inUseIds }),
      ).kind;

    // 0.5 + 1.5 GB of voice models fits 6 GB; 5 + 1.5 does not.
    expect(availability([smallChat.id])).toBe('automatic');
    expect(availability([bigChat.id])).toBe('manual');
  });

  test('counts a download on its way as held in memory', () => {
    const bigChat = buildModel(6, { parts: [part(5)] });

    expect(
      curatedAvailability(
        CURATED_VOICE_PIPELINE_MODELS,
        inventory({ downloads: [downloadOf(bigChat)] }),
      ),
    ).toEqual({ kind: 'manual' });
  });

  test('takes the models to fit when the device RAM is unknown', () => {
    expect(
      curatedAvailability(
        CURATED_VOICE_ONLY_MODELS,
        inventory({ catalogue: { models: [stt, tts, vad], ramGB: undefined } }),
      ).kind,
    ).toBe('automatic');
  });

  test('waits for the catalogue, unless nothing is missing', () => {
    expect(
      curatedAvailability(
        CURATED_VOICE_PIPELINE_MODELS,
        inventory({ catalogue: 'loading' }),
      ),
    ).toEqual({ kind: 'loading' });
    expect(
      curatedAvailability(
        [curatedChatModel(chat.id)],
        inventory({ catalogue: 'loading', installed: [chat] }),
      ),
    ).toEqual({ kind: 'ready' });
  });

  test('leaves it to the user when the catalogue could not be fetched', () => {
    expect(
      curatedAvailability(
        CURATED_VOICE_PIPELINE_MODELS,
        inventory({ catalogue: 'failed' }),
      ),
    ).toEqual({ kind: 'manual' });
  });

  test("any chat model covers the default pick, but not the user's own pick", () => {
    const otherChat = buildModel(9);

    expect(
      curatedAvailability(
        CURATED_VOICE_PIPELINE_MODELS,
        inventory({ installed: [otherChat] }),
      ),
    ).toEqual(expect.objectContaining({ models: [stt, tts, vad] }));
    expect(
      curatedAvailability(
        [curatedChatModel(chat.id)],
        inventory({ installed: [otherChat] }),
      ),
    ).toEqual(expect.objectContaining({ models: [chat] }));
  });
});

describe('onboardingChatModel', () => {
  const bonsai = buildModel(15, {
    tags: ['Great First Pick'],
    parts: [part(0.57)],
  });
  const lfm3 = buildModel(26, {
    tags: ['Agentic capabilities', 'Recommended'],
    parts: [part(1.1)],
  });
  const gemmaVision = buildModel(27, {
    pipeline: ModelPipeline.imageAudioTextToText,
    tags: ['Recommended', 'Agentic capabilities'],
    parts: [part(2.5), { ...part(1), type: 'projection-model' }],
  });
  const untagged = buildModel(12, { parts: [part(0.1)] });
  const models = [gemmaVision, untagged, lfm3, bonsai, stt];

  test.each([
    ['a 4 GB phone', 3.6, bonsai],
    ['a 6 GB phone', 5.6, bonsai],
    ['an 8 GB phone', 7.4, lfm3],
    ['a 10 GB phone', 9.3, lfm3],
    ['a 12 GB phone', 10.9, gemmaVision],
    ['a 16 GB phone', 14.8, gemmaVision],
    ['a phone whose RAM cannot be read', undefined, lfm3],
  ])('offers %s a single suggested model', (_case, ramGB, expected) => {
    expect(onboardingChatModel({ models, ramGB })).toBe(expected);
  });

  test('offers the largest suggested model when there are fewer', () => {
    expect(onboardingChatModel({ models: [bonsai, lfm3], ramGB: 10.9 })).toBe(
      lfm3,
    );
  });

  test('skips the suggested models the device cannot run', () => {
    // iPhone 15 Pro: Gemma 4 vision does not fit, the next one down is offered.
    expect(
      onboardingChatModel({ models: [bonsai, gemmaVision], ramGB: 7.4 }),
    ).toBe(bonsai);
  });

  test('offers none when no suggested model fits, whatever else does', () => {
    // 2.5 GB on iOS leaves 0.5 GB.
    expect(
      onboardingChatModel({ models: [bonsai, untagged], ramGB: 2.5 }),
    ).toBeUndefined();
  });
});

describe('curatedOnboardingModels', () => {
  const embedding = buildModel(5, {
    pipeline: ModelPipeline.featureExtraction,
    tags: ['Recommended'],
    parts: [part(0.31)],
  });
  const searchInventory = inventory({
    catalogue: { models: [chat, stt, tts, vad, embedding], ramGB: 8 },
  });

  test('adds the recommended embedding model only to the search setups', () => {
    const resolve = (setup: ModelSetup) => {
      const availability = curatedAvailability(
        curatedOnboardingModels(chat.id, setup),
        searchInventory,
      );
      return availability.kind === 'automatic'
        ? availability.models.map(({ id }) => id)
        : [];
    };

    expect(resolve('textOnly')).toEqual([chat.id]);
    expect(resolve('textAndVoice')).toEqual([chat.id, stt.id, tts.id, vad.id]);
    expect(resolve('textAndSearch')).toEqual([chat.id, embedding.id]);
    expect(resolve('allModels')).toEqual([
      chat.id,
      stt.id,
      tts.id,
      vad.id,
      embedding.id,
    ]);
  });
});
