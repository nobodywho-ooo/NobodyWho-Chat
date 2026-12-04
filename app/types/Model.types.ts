export interface ModelPart {
  url: string;
  fileName: string; // Path of the file relative to the model's root directory, may contain subdirectories (e.g. "onnx/vocoder.onnx")
  type: string; // values: chat-model | projection-model | tts-file...
  path: string;
  sizeGB: number;
}

export interface Model {
  id: number;
  name: string;
  sizeGB: number;
  parameterCountBillions: number;
  author: string;
  family: string;
  thinking: boolean;
  toolCalling: boolean;
  huggingfaceUrl: string;
  parts: ModelPart[];
  pipeline: ModelPipeline;
  tags: string[];
  languages: string[];
  supportedFileFormat: string[];
  order?: number;
}

// A model part plus how far its download has got — everything needed to compute
// overall progress from the database alone, weighted by each part's size.
export interface ModelDownloadPart extends ModelPart {
  // Download progress for this part, as a fraction between 0 and 1.
  progress: number;
}

export interface ModelDownload {
  // Snapshot of the model being downloaded, so it can be rendered before it exists in the `models` table.
  model: Model;
  // Per-part download progress; the source of truth for the overall progress.
  partsProgress: ModelDownloadPart[];
}

export enum ModelPipeline {
  textGeneration = 'textGeneration',
  imageToImage = 'imageToImage',
  imageTextToText = 'imageTextToText',
  audioTextToText = 'audioTextToText',
  imageAudioTextToText = 'imageAudioTextToText',
  featureExtraction = 'featureExtraction',
  textRanking = 'textRanking',
  textToSpeech = 'textToSpeech',
  speechToText = 'speechToText',
  voiceActivityDetection = 'voiceActivityDetection',
}

export const pipelineLabel: Record<ModelPipeline, string> = {
  [ModelPipeline.textGeneration]: 'Text generation',
  [ModelPipeline.imageToImage]: 'Image to Image',
  [ModelPipeline.imageTextToText]: 'Image/Text to Text',
  [ModelPipeline.audioTextToText]: 'Audio/Text to Text',
  [ModelPipeline.imageAudioTextToText]: 'Image/Audio/Text to Text',
  [ModelPipeline.featureExtraction]: 'Feature extraction',
  [ModelPipeline.textRanking]: 'Text ranking',
  [ModelPipeline.textToSpeech]: 'Text to Speech',
  [ModelPipeline.speechToText]: 'Speech to Text',
  [ModelPipeline.voiceActivityDetection]: 'Voice Activity Detection',
};

export type ChatPipeline =
  | ModelPipeline.textGeneration
  | ModelPipeline.imageTextToText
  | ModelPipeline.audioTextToText
  | ModelPipeline.imageAudioTextToText;

export const isChatPipeline = (
  pipeline: ModelPipeline,
): pipeline is ChatPipeline =>
  pipeline === ModelPipeline.textGeneration ||
  pipeline === ModelPipeline.imageTextToText ||
  pipeline === ModelPipeline.audioTextToText ||
  pipeline === ModelPipeline.imageAudioTextToText;

export const isTtsPipeline = (pipeline: ModelPipeline): boolean =>
  pipeline === ModelPipeline.textToSpeech;

export const isSttPipeline = (pipeline: ModelPipeline): boolean =>
  pipeline === ModelPipeline.speechToText;

export const isVadPipeline = (pipeline: ModelPipeline): boolean =>
  pipeline === ModelPipeline.voiceActivityDetection;

export const isEmbeddingPipeline = (pipeline: ModelPipeline): boolean =>
  pipeline === ModelPipeline.featureExtraction;

// Only chat-capable pipelines may reach the chat backend; anything else (a
// text-to-speech, speech-to-text or embedding model) would be silently loaded
// as a GGUF chat model and fail deep in the native layer — throw at the
// boundary instead. Allowlist, so a pipeline added later has to opt in rather
// than defaulting to textGeneration and failing natively.
export const toChatPipeline = (pipeline: ModelPipeline): ChatPipeline => {
  if (isChatPipeline(pipeline)) {
    return pipeline;
  }
  throw new Error(`toChatPipeline: ${pipeline} is not a chat pipeline`);
};

// The roles a downloaded model can be selected for. Each maps to exactly one
// `…IdInUse` key in app state and one pipeline predicate, so the code that has
// to walk every role — loading on launch, releasing on background, clearing
// stale ids, auto-selecting a fresh download — iterates this table instead of
// repeating the same four branches. Adding a role means adding one entry here.
export enum ModelSlot {
  chat = 'chat',
  tts = 'tts',
  stt = 'stt',
  vad = 'vad',
  embedding = 'embedding',
}

export type ModelSlotIdKey =
  | 'modelIdInUse'
  | 'ttsModelIdInUse'
  | 'sttModelIdInUse'
  | 'vadModelIdInUse'
  | 'embeddingModelIdInUse';

export interface ModelSlotSpec {
  slot: ModelSlot;
  appStateKey: ModelSlotIdKey;
  accepts: (pipeline: ModelPipeline) => boolean;
}

export const MODEL_SLOTS: readonly ModelSlotSpec[] = [
  {
    slot: ModelSlot.chat,
    appStateKey: 'modelIdInUse',
    accepts: isChatPipeline,
  },
  {
    slot: ModelSlot.tts,
    appStateKey: 'ttsModelIdInUse',
    accepts: isTtsPipeline,
  },
  {
    slot: ModelSlot.stt,
    appStateKey: 'sttModelIdInUse',
    accepts: isSttPipeline,
  },
  {
    slot: ModelSlot.vad,
    appStateKey: 'vadModelIdInUse',
    accepts: isVadPipeline,
  },
  {
    slot: ModelSlot.embedding,
    appStateKey: 'embeddingModelIdInUse',
    accepts: isEmbeddingPipeline,
  },
];

export const slotForPipeline = (
  pipeline: ModelPipeline,
): ModelSlot | undefined =>
  MODEL_SLOTS.find(entry => entry.accepts(pipeline))?.slot;

export const modelSlotSpec = (slot: ModelSlot): ModelSlotSpec => {
  const spec = MODEL_SLOTS.find(entry => entry.slot === slot);

  if (!spec) {
    throw new Error(`modelSlotSpec: unknown slot ${slot}`);
  }

  return spec;
};

export const pipelineIngestsImage = (pipeline: ChatPipeline): boolean =>
  pipeline === ModelPipeline.imageTextToText ||
  pipeline === ModelPipeline.imageAudioTextToText;

export const pipelineIngestsAudio = (pipeline: ChatPipeline): boolean =>
  pipeline === ModelPipeline.audioTextToText ||
  pipeline === ModelPipeline.imageAudioTextToText;

export enum ModelRuntime {
  nobodywho = 'nobodywho',
  appleFoundation = 'appleFoundation',
}

/** The runtimes whose models the OS ships: every one but nobodywho. */
export type SystemRuntime = Exclude<ModelRuntime, ModelRuntime.nobodywho>;

// A model the OS ships. `key` is what its runtime is asked for — not the model
// behind it: the OS picks that, so a new OS model arrives under the same key
// and keeps the row (and the conversations referencing it). A new kind of
// system model needs its own engine code, and with it a new entry here.
export interface SystemModelSpec {
  id: number;
  runtime: SystemRuntime;
  key: string;
  name: string;
}

// Whether a system model can run here, in terms every runtime maps its own
// answer into (Apple's SystemLanguageModel.Availability, and so on).
export type SystemModelAvailability =
  | 'available'
  /** The OS is getting it ready (its assets downloading or setting up). */
  | 'preparing'
  /** The OS couldn't say. Treated as preparing. */
  | 'unknown'
  /**
   * The device can run it, but the OS leaves its download to the app
   * (downloadSystemModel starts it).
   */
  | 'downloadable'
  /** Switched off by the user, in the system settings. */
  | 'turnedOff'
  | 'deviceNotEligible'
  | 'unsupportedOS'
  /** Can't run here for another reason (a missing entitlement, say). */
  | 'other';

export interface SystemModelCheck {
  availability: SystemModelAvailability;
  model?: Model;
}

// What systemModels needs from a runtime that ships system models.
export interface SystemModelRuntime {
  /** Whether the model can run here, with its row when it can. */
  check: (spec: SystemModelSpec) => Promise<SystemModelCheck>;
  /**
   * Downloads a 'downloadable' model, resolving once it is done. Only for a
   * runtime whose OS leaves the download to the app.
   */
  download?: (spec: SystemModelSpec) => Promise<void>;
}

export const APPLE_FOUNDATION_MODEL_ID = -1;

// Append only, and never reuse an id: conversations reference these rows.
// The Apple key is @react-native-ai/apple's model name ('system' for
// SystemLanguageModel.default; 'private-cloud-compute' would be the next one).
export const SYSTEM_MODELS: readonly SystemModelSpec[] = [
  {
    id: APPLE_FOUNDATION_MODEL_ID,
    runtime: ModelRuntime.appleFoundation,
    key: 'system',
    name: 'Apple Intelligence',
  },
];

export const systemModelSpec = (id: number): SystemModelSpec | undefined =>
  SYSTEM_MODELS.find(spec => spec.id === id);

export const modelRuntime = (model: Pick<Model, 'id'>): ModelRuntime =>
  systemModelSpec(model.id)?.runtime ?? ModelRuntime.nobodywho;

export const isSystemModel = (model: Pick<Model, 'id'>): boolean =>
  systemModelSpec(model.id) !== undefined;
