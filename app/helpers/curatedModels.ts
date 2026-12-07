import {
  isChatPipeline,
  isEmbeddingPipeline,
  isSttPipeline,
  isTtsPipeline,
  isVadPipeline,
  Model,
  ModelDownload,
  ModelPipeline,
} from 'types';
import {
  fitsInDeviceMemory,
  modelRequiredMemoryGB,
  TWELVE_GB_PHONE_MIN_RAM_GB,
} from './deviceMemory';
import { modelDownloadSizeGB } from './diskSpace';
import { DeviceCatalogue } from './modelCatalogue';

export const RECOMMENDED_TAG = 'Recommended';
export const FIRST_PICK_TAG = 'Great First Pick';
export const AGENTIC_TAG = 'Agentic capabilities';

// Tool calling is only offered to models the catalogue tags as agentic, even
// when `toolCalling` is set: other models misuse or never emit tool calls.
export const supportsToolCalling = (model: Model): boolean =>
  model.toolCalling && model.tags.includes(AGENTIC_TAG);

export interface CuratedModel {
  accepts: (pipeline: ModelPipeline) => boolean;
  matches: (model: Model) => boolean;
  exactMatch?: boolean;
}

// Whether `model`, installed or downloading, already takes care of `curated`.
const fulfills = (model: Model, curated: CuratedModel): boolean =>
  curated.accepts(model.pipeline) &&
  (!curated.exactMatch || curated.matches(model));

const hasTag = (tag: string) => (model: Model) => model.tags.includes(tag);

export const CURATED_TEXT_MODELS: readonly CuratedModel[] = [
  { accepts: isChatPipeline, matches: hasTag(FIRST_PICK_TAG) },
];

export const curatedChatModel = (modelId: number): CuratedModel => ({
  accepts: isChatPipeline,
  matches: model => model.id === modelId,
  exactMatch: true,
});

export const CURATED_VOICE_ONLY_MODELS: readonly CuratedModel[] = [
  { accepts: isSttPipeline, matches: hasTag(RECOMMENDED_TAG) },
  { accepts: isTtsPipeline, matches: hasTag(RECOMMENDED_TAG) },
  { accepts: isVadPipeline, matches: hasTag(RECOMMENDED_TAG) },
];

export const CURATED_SEARCH_MODELS: readonly CuratedModel[] = [
  { accepts: isEmbeddingPipeline, matches: hasTag(RECOMMENDED_TAG) },
];

// What onboarding downloads: the picked chat model alone, or with the voice
// models, the web-search embedding model, or both.
export type ModelSetup =
  'textOnly' | 'textAndVoice' | 'textAndSearch' | 'allModels';

const SETUP_ADDS_VOICE: Record<ModelSetup, boolean> = {
  textOnly: false,
  textAndVoice: true,
  textAndSearch: false,
  allModels: true,
};

const SETUP_ADDS_SEARCH: Record<ModelSetup, boolean> = {
  textOnly: false,
  textAndVoice: false,
  textAndSearch: true,
  allModels: true,
};

export const curatedOnboardingModels = (
  modelId: number,
  setup: ModelSetup,
): CuratedModel[] => [
  curatedChatModel(modelId),
  ...(SETUP_ADDS_VOICE[setup] ? CURATED_VOICE_ONLY_MODELS : []),
  ...(SETUP_ADDS_SEARCH[setup] ? CURATED_SEARCH_MODELS : []),
];

export const CURATED_VOICE_PIPELINE_MODELS: readonly CuratedModel[] = [
  ...CURATED_TEXT_MODELS,
  ...CURATED_VOICE_ONLY_MODELS,
];

const resolveCuratedModels = (
  curated: readonly CuratedModel[],
  catalogue: readonly Model[],
): Model[] =>
  curated.flatMap(({ accepts, matches }) => {
    const model = catalogue.find(
      candidate => accepts(candidate.pipeline) && matches(candidate),
    );

    return model ? [model] : [];
  });

// `curated` models state:
// - ready: every entry is installed.
// - inProgress: downloads on their way, running or interrupted.
// - automatic: the missing models can be downloaded in one go, and fit in RAM
// - manual: the user has to pick models from the Models screen on their own (for e.g small RAM)
// - loading: init state not known yet.
export type CuratedAvailability =
  | { kind: 'loading' }
  | { kind: 'ready' }
  | { kind: 'inProgress'; downloads: readonly ModelDownload[] }
  | {
      kind: 'automatic';
      models: readonly Model[];
      sizeGB: number;
      pending: readonly ModelDownload[];
    }
  | { kind: 'manual' };

// What the device has, and what the catalogue offers it.
export interface ModelInventory {
  installed: readonly Model[];
  downloads: readonly ModelDownload[];
  inUseIds: readonly number[];
  catalogue: DeviceCatalogue | 'loading' | 'failed';
}

export const curatedAvailability = (
  curated: readonly CuratedModel[],
  { installed, downloads, inUseIds, catalogue }: ModelInventory,
): CuratedAvailability => {
  const inMemory: Model[] = [];
  const pending: ModelDownload[] = [];
  const missing: CuratedModel[] = [];

  curated.forEach(entry => {
    const candidates = installed.filter(model => fulfills(model, entry));

    if (candidates.length > 0) {
      inMemory.push(
        candidates.find(model => inUseIds.includes(model.id)) ?? candidates[0],
      );
      return;
    }

    const download = downloads.find(({ model }) => fulfills(model, entry));

    if (download) {
      inMemory.push(download.model);
      pending.push(download);
      return;
    }

    missing.push(entry);
  });

  if (missing.length === 0) {
    return pending.length > 0
      ? { kind: 'inProgress', downloads: pending }
      : { kind: 'ready' };
  }

  if (catalogue === 'loading') {
    return { kind: 'loading' };
  }

  if (catalogue === 'failed') {
    return { kind: 'manual' };
  }

  const models = resolveCuratedModels(missing, catalogue.models);

  if (
    models.length < missing.length ||
    !fitsInDeviceMemory([...inMemory, ...models], catalogue.ramGB)
  ) {
    return { kind: 'manual' };
  }

  return {
    kind: 'automatic',
    models,
    sizeGB: models.reduce((sum, model) => sum + modelDownloadSizeGB(model), 0),
    pending,
  };
};

const ONBOARDING_CHAT_TAGS = [RECOMMENDED_TAG, FIRST_PICK_TAG];

// Which of the suggested chat models onboarding offers, by the phone's
// marketed RAM: up to 6 GB the smallest, under 12 GB the next one, 12 GB and
// up the largest. Phones report less than they're sold with (an "8 GB" one
// ~7.4 GB, a "12 GB" one 10.7–11.3 GB), hence the thresholds sitting between
// the marketed sizes. Ordered largest first; `rank` counts from the smallest.
const ONBOARDING_TIERS: readonly { minRamGB: number; rank: number }[] = [
  { minRamGB: TWELVE_GB_PHONE_MIN_RAM_GB, rank: 2 },
  { minRamGB: 6.5, rank: 1 },
  { minRamGB: 0, rank: 0 },
];

// The rank offered when the RAM can't be read.
const UNKNOWN_RAM_RANK = 1;

// The chat model onboarding offers: among the suggested chat models the device
// can run, smallest first, the one at the device's rank, or the largest when
// there are fewer. Undefined when none fits.
export const onboardingChatModel = ({
  models,
  ramGB,
}: DeviceCatalogue): Model | undefined => {
  const suggested = models
    .filter(
      model =>
        isChatPipeline(model.pipeline) &&
        model.tags.some(tag => ONBOARDING_CHAT_TAGS.includes(tag)) &&
        fitsInDeviceMemory([model], ramGB),
    )
    .sort((a, b) => modelRequiredMemoryGB(a) - modelRequiredMemoryGB(b));

  if (suggested.length === 0) {
    return undefined;
  }

  const rank =
    ramGB === undefined
      ? UNKNOWN_RAM_RANK
      : (ONBOARDING_TIERS.find(({ minRamGB }) => ramGB >= minRamGB)?.rank ?? 0);

  return suggested[Math.min(rank, suggested.length - 1)];
};
