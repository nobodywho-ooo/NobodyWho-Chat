import { Platform } from 'react-native';
import type { Spec } from '@react-native-ai/apple/src/NativeAppleLLM';
import { log } from 'helpers';

export type NativeAppleLLM = Spec;
export type { AppleMessage } from '@react-native-ai/apple/src/NativeAppleLLM';

// Only the TurboModule spec is imported from @react-native-ai/apple, by its
// source path. The package root also evaluates its Vercel AI SDK provider,
// whose streaming needs a web ReadableStream this app (plain
// @react-native/metro-config, no Expo winter globals) doesn't install, and
// registers four TurboModules we don't use. iOS only: the package ships no
// Android code, and the spec's getEnforcing throws where nothing registered it.
let cached: NativeAppleLLM | null | undefined;

export const nativeAppleLLM = (): NativeAppleLLM | null => {
  if (cached !== undefined) {
    return cached;
  }

  if (Platform.OS !== 'ios') {
    cached = null;
    return cached;
  }

  try {
    cached = (
      require('@react-native-ai/apple/src/NativeAppleLLM') as {
        default: NativeAppleLLM;
      }
    ).default;
  } catch (error) {
    log('nativeAppleLLM: TurboModule not available', error);
    cached = null;
  }

  return cached;
};

// The library's tool bridge: Swift looks a tool's JS function up here by the
// id it was given in the call's `tools`, and calls it with the model's
// arguments as a JSON string. Entries must outlive the generation they serve
// and be removed after it.
type AppleToolFunction = (argumentsJson: string) => unknown;

const toolRegistry = (): Record<string, AppleToolFunction> => {
  const global = globalThis as typeof globalThis & {
    __APPLE_LLM_TOOLS__?: Record<string, AppleToolFunction>;
  };
  global.__APPLE_LLM_TOOLS__ ??= {};

  return global.__APPLE_LLM_TOOLS__;
};

export const registerAppleTool = (
  id: string,
  call: AppleToolFunction,
): void => {
  toolRegistry()[id] = call;
};

export const unregisterAppleTool = (id: string): void => {
  delete toolRegistry()[id];
};

export type AppleAvailability =
  | 'available'
  | 'deviceNotEligible'
  | 'appleIntelligenceNotEnabled'
  | 'modelNotReady'
  | 'systemNotReady'
  | 'missingEntitlement'
  | 'unsupportedOS'
  | 'unknown';

export interface AppleModelInfo {
  availability: AppleAvailability;
  supportsLocale: boolean;
  supportedLanguages: string[];
  supportsReasoning: boolean;
  supportsTokenCounting: boolean;
  supportsImagePrompts: boolean;
  contextSize?: number;
}

const UNAVAILABLE: AppleModelInfo = {
  availability: 'unsupportedOS',
  supportsLocale: false,
  supportedLanguages: [],
  supportsReasoning: false,
  supportsTokenCounting: false,
  supportsImagePrompts: false,
};

// The library's name for the model to ask for: 'system' is
// SystemLanguageModel.default (the on-device model, whichever the OS ships).
export const APPLE_SYSTEM_MODEL_KEY = 'system';

export const getAppleModelInfo = async (
  model: string = APPLE_SYSTEM_MODEL_KEY,
  locale?: string,
): Promise<AppleModelInfo> => {
  const native = nativeAppleLLM();

  if (!native) {
    return UNAVAILABLE;
  }

  try {
    const info = (await native.getModelInfo(locale, model)) as Partial<
      AppleModelInfo & { availability: string }
    >;

    return {
      availability: (info.availability as AppleAvailability) ?? 'unknown',
      supportsLocale: info.supportsLocale ?? false,
      supportedLanguages: info.supportedLanguages ?? [],
      supportsReasoning: info.supportsReasoning ?? false,
      supportsTokenCounting: info.supportsTokenCounting ?? false,
      supportsImagePrompts: info.supportsImagePrompts ?? false,
      contextSize:
        typeof info.contextSize === 'number' && info.contextSize > 0
          ? info.contextSize
          : undefined,
    };
  } catch (error) {
    // Rejects with UNSUPPORTED_OS before iOS 26: a real answer.
    if ((error as { code?: unknown })?.code === 'UNSUPPORTED_OS') {
      return UNAVAILABLE;
    }

    log('getAppleModelInfo failed', error);
    throw error;
  }
};
