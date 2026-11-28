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

// The slot a model can occupy, or undefined for a pipeline nothing can load
// yet (textRanking, imageToImage).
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

// What runs a model. Downloaded GGUF/ONNX models go through nobodywho; system
// models ship with the OS and are only ever chat models. A system model still
// gets a row in `models` (conversations reference it by id), under a reserved
// negative id no catalogue entry can take.
export enum ModelRuntime {
  nobodywho = 'nobodywho',
  appleFoundation = 'appleFoundation',
}

export const APPLE_FOUNDATION_MODEL_ID = -1;

export const modelRuntime = (model: Pick<Model, 'id'>): ModelRuntime =>
  model.id === APPLE_FOUNDATION_MODEL_ID
    ? ModelRuntime.appleFoundation
    : ModelRuntime.nobodywho;

/** Ships with the OS: nothing to download, nothing to delete. */
export const isSystemModel = (model: Pick<Model, 'id'>): boolean =>
  modelRuntime(model) !== ModelRuntime.nobodywho;
