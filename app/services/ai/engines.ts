import {
  Chat,
  Encoder,
  Tool,
  Model as NobodyWhoModel,
  SamplerConfig,
  SpeechToText,
  TextToSpeech,
  VoiceActivityDetection,
} from 'react-native-nobodywho';
import {
  downloadedPartPath,
  implicitThinkOpen,
  log,
  modelDirectoryPath,
  multimodalContextSize,
  resolveSttQuantization,
  supportsToolCalling,
  ttsEngineForModel,
} from 'helpers';
import {
  Model,
  ModelPipeline,
  ModelRuntime,
  ModelSlot,
  modelRuntime,
  systemModelSpec,
  toChatPipeline,
} from 'types';

import { DemoChatEngine } from '../demo/demoChatEngine';
import { demoCannedReply, isDemoMode, isDemoModelId } from '../demo/demoMode';
import { buildChatTools, chatToolSpecs } from '../tools';
import { AppleChatEngine } from './apple/AppleChatEngine';
import { appleChatPipeline } from './apple/appleSystemModel';
import {
  APPLE_SYSTEM_MODEL_KEY,
  getAppleModelInfo,
  nativeAppleLLM,
} from './apple/nativeAppleLLM';
import { ChatEngine, ChatEngineError } from './chatEngine';
import { EngineSpec, NativeInstance } from './nativeSlot';
import {
  VAD_MIN_SILENCE_MS,
  VAD_MIN_SPEECH_MS,
  VAD_SAMPLE_RATE,
  VAD_THRESHOLD,
  clampContextSize,
} from './tuning';

export interface ChatOptions {
  useGpu?: boolean;
  systemPrompt?: string;
  sampler?: SamplerConfig;
  contextSize?: number;
  thinking?: boolean;
  toolCalling?: boolean;
}

export interface TtsOptions {
  voice?: string;
  language?: string;
}

export interface SttOptions {
  language?: string;
}

export type VadOptions = Record<never, never>;

export type EmbeddingOptions = Record<never, never>;

const missingPart = (model: Model, type: string) =>
  new Error(
    `AiService: ${type} file missing for model ${model.id} (${model.name}) — re-download required`,
  );

// Where a part of `type` was downloaded to. Undefined when the model declares no
// such part, but a failure when it declares one that isn't on disk.
const optionalPartPath = (model: Model, type: string): string | undefined => {
  const part = model.parts.find(candidate => candidate.type === type);

  if (!part) {
    return undefined;
  }

  const path = downloadedPartPath(model.id, part.fileName);

  if (!path) {
    throw missingPart(model, type);
  }

  return path;
};

// As above, for a part the engine cannot load without.
const requiredPartPath = (model: Model, type: string): string => {
  const path = optionalPartPath(model, type);

  if (!path) {
    throw missingPart(model, type);
  }

  return path;
};

// The folder-based loaders (TTS, STT, VAD) are pointed at the model's directory
// rather than at named files, so every declared part has to be on disk first.
const modelDirectoryWithAllParts = (model: Model): string => {
  const missing = model.parts.find(
    part => downloadedPartPath(model.id, part.fileName) === null,
  );

  if (missing) {
    throw new Error(
      `AiService: file ${missing.fileName} missing for model ${model.id} (${model.name}) — re-download required`,
    );
  }

  return modelDirectoryPath(model.id);
};

type ChatOpen = EngineSpec<ChatEngine, ChatOptions>['open'];

// nobodywho's Chat has setTools but no on/off switch: keep the tools it was
// opened with so a turn can withhold them and the next one offer them again.
// Only flipping between some and none re-selects the template (and re-prefills),
// so repeated calls with the same value are skipped.
const withToolSwitch = (chat: Chat, tools: Tool[]): ChatEngine => {
  let offered = tools.length > 0;

  return Object.assign(chat, {
    async setToolsEnabled(enabled: boolean): Promise<void> {
      const next = enabled && tools.length > 0;

      if (next === offered) {
        return;
      }

      await chat.setTools(next ? tools : []);
      offered = next;
    },
  });
};

const openNobodyWhoChat: ChatOpen = async (model, opts) => {
  const modelPath = requiredPartPath(model, 'chat-model');

  const projectionModelPath =
    model.pipeline === ModelPipeline.textGeneration
      ? undefined
      : optionalPartPath(model, 'projection-model');

  const loaded = await NobodyWhoModel.load({
    modelPath,
    projectionModelPath,
    useGpu: opts.useGpu ?? true,
  });

  const trainedForContext =
    Number.isFinite(loaded.maxCtx) && loaded.maxCtx > 0
      ? loaded.maxCtx
      : undefined;

  const multimodalCap = projectionModelPath
    ? await multimodalContextSize(model)
    : undefined;

  const requestedContext =
    multimodalCap === undefined
      ? opts.contextSize
      : Math.min(opts.contextSize ?? multimodalCap, multimodalCap);

  const contextSize = clampContextSize(requestedContext, trainedForContext);

  if (requestedContext !== undefined && contextSize !== requestedContext) {
    log(
      `AiService chat: context ${requestedContext} exceeds what model ${model.id} (${model.name}) was trained for — using ${contextSize}`,
    );
  }

  const enableThinking = model.thinking && (opts.thinking ?? true);

  const useTools =
    supportsToolCalling(model) &&
    (opts.toolCalling ?? true) &&
    model.pipeline === ModelPipeline.textGeneration;
  const tools = useTools ? buildChatTools() : [];

  let instance: ChatEngine;

  try {
    const chat = new Chat({
      model: loaded,
      tools: tools.length > 0 ? tools : undefined,
      systemPrompt: opts.systemPrompt,
      sampler: opts.sampler,
      contextSize,
      templateVariables: { enable_thinking: enableThinking },
    });
    instance = withToolSwitch(chat, tools);
  } catch (error) {
    loaded.destroy();
    throw error;
  }

  try {
    loaded.destroy();
  } catch (error) {
    log('AiService chat: releasing the model handle failed', error);
  }

  return {
    instance,
    state: {
      chatPipeline: toChatPipeline(model.pipeline),
      chatCanThink: model.thinking,
      chatThinkOpen: implicitThinkOpen(model, model.thinking),
    },
  };
};

// Apple Foundation Models: nothing to load from disk, the OS holds the model.
// Availability is checked here rather than trusted from launch, since Apple
// Intelligence can be switched off or still be downloading its assets.
const openAppleChat: ChatOpen = async (model, opts) => {
  const native = nativeAppleLLM();
  const key = systemModelSpec(model.id)?.key ?? APPLE_SYSTEM_MODEL_KEY;
  const info = await getAppleModelInfo(key);

  if (!native || info.availability !== 'available') {
    throw new ChatEngineError(
      'unavailable',
      `AiService: Apple Foundation Models unavailable (${info.availability})`,
    );
  }

  const canThink = info.supportsReasoning;

  const useTools = supportsToolCalling(model) && (opts.toolCalling ?? true);

  return {
    instance: new AppleChatEngine({
      native,
      modelKey: key,
      systemPrompt: opts.systemPrompt,
      contextSize: info.contextSize,
      canThink,
      thinking: canThink && (opts.thinking ?? true),
      tools: useTools ? chatToolSpecs() : [],
      countsTokens:
        info.supportsTokenCounting && key === APPLE_SYSTEM_MODEL_KEY,
      acceptsImages: info.supportsImagePrompts,
    }),
    state: {
      chatPipeline: appleChatPipeline(info),
      chatCanThink: canThink,
      chatThinkOpen: undefined,
    },
  };
};

const openDemoChat: ChatOpen = async model => ({
  instance: new DemoChatEngine(demoCannedReply),
  state: {
    chatPipeline: toChatPipeline(model.pipeline),
    chatCanThink: model.thinking,
    chatThinkOpen: undefined,
  },
});

// Exhaustive on purpose: a new runtime doesn't typecheck until it says how
// its chat opens, rather than falling through to nobodywho.
const CHAT_OPENERS: Record<ModelRuntime, ChatOpen> = {
  [ModelRuntime.nobodywho]: openNobodyWhoChat,
  [ModelRuntime.appleFoundation]: openAppleChat,
};

export const CHAT_ENGINE: EngineSpec<ChatEngine, ChatOptions> = {
  slot: ModelSlot.chat,
  cleared: {
    chatPipeline: ModelPipeline.textGeneration,
    chatCanThink: false,
    chatThinkOpen: undefined,
  },
  stop: instance => instance.stopGeneration(),
  open: (model, opts) =>
    isDemoMode() && isDemoModelId(model.id)
      ? openDemoChat(model, opts)
      : CHAT_OPENERS[modelRuntime(model)](model, opts),
};

// Demo mode
const withDemoStandIn = <TInstance extends NativeInstance, TOptions>(
  spec: EngineSpec<TInstance, TOptions>,
): EngineSpec<TInstance, TOptions> => ({
  ...spec,
  open: (model, opts) =>
    isDemoMode() && isDemoModelId(model.id)
      ? Promise.resolve({
          instance: { destroy: () => undefined } as unknown as TInstance,
        })
      : spec.open(model, opts),
});

export const TTS_ENGINE: EngineSpec<TextToSpeech, TtsOptions> = withDemoStandIn(
  {
    slot: ModelSlot.tts,

    open: async (model, opts) => {
      const source = modelDirectoryWithAllParts(model);
      const engine = ttsEngineForModel(model);

      if (!engine) {
        throw new Error(
          `AiService: unsupported TTS engine for model ${model.id} (${model.name}, family "${model.family}")`,
        );
      }

      const instance = await TextToSpeech.load({
        source,
        architecture: engine.architecture,
        voice: opts.voice,
        language: opts.language,
      });

      return { instance };
    },
  },
);

export const STT_ENGINE: EngineSpec<SpeechToText, SttOptions> = withDemoStandIn(
  {
    slot: ModelSlot.stt,

    open: async (model, opts) => ({
      instance: await SpeechToText.load({
        source: modelDirectoryWithAllParts(model),
        language: opts.language,
        quantization: resolveSttQuantization(model),
      }),
    }),
  },
);

export const VAD_ENGINE: EngineSpec<VoiceActivityDetection, VadOptions> =
  withDemoStandIn({
    slot: ModelSlot.vad,

    open: async model => ({
      instance: await VoiceActivityDetection.load({
        source: modelDirectoryWithAllParts(model),
        sampleRate: VAD_SAMPLE_RATE,
        threshold: VAD_THRESHOLD,
        minSpeechDurationMs: VAD_MIN_SPEECH_MS,
        minSilenceDurationMs: VAD_MIN_SILENCE_MS,
      }),
    }),
  });

// Encoders only ever see one search chunk at a time (≤ 256 estimated tokens,
// see EMBEDDING_CHUNK_TOKEN_BUDGET), so a small context keeps the KV buffer —
// which sits next to the chat model's for the length of a search — small.
const EMBEDDING_CONTEXT_SIZE = 512;

export const EMBEDDING_ENGINE: EngineSpec<Encoder, EmbeddingOptions> =
  withDemoStandIn({
    slot: ModelSlot.embedding,

    open: async model => {
      const part = model.parts[0];
      const modelPath = part
        ? downloadedPartPath(model.id, part.fileName)
        : null;

      if (!modelPath) {
        throw missingPart(model, part?.type ?? 'embedding-model');
      }

      const loaded = await NobodyWhoModel.load({ modelPath, useGpu: true });

      try {
        return {
          instance: await Encoder.create({
            model: loaded,
            contextSize: EMBEDDING_CONTEXT_SIZE,
          }),
        };
      } catch (error) {
        loaded.destroy();
        throw error;
      }
    },
  });
