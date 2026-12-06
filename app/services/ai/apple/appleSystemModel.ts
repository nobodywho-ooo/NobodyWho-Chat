import { Platform } from 'react-native';
import { AGENTIC_TAG } from 'helpers';
import {
  APPLE_FOUNDATION_MODEL_ID,
  Model,
  ModelPipeline,
  SystemModelAvailability,
  SystemModelCheck,
  SystemModelRuntime,
  SystemModelSpec,
} from 'types';

import {
  AppleModelVariant,
  appleParameterCountBillions,
  appleModelSupportsToolCalling,
  getAppleModelVariant,
} from './appleModelVariant';
import {
  AppleAvailability,
  AppleModelInfo,
  getAppleModelInfo,
} from './nativeAppleLLM';

export const appleChatPipeline = (
  info: Pick<AppleModelInfo, 'supportsImagePrompts'>,
): ModelPipeline.textGeneration | ModelPipeline.imageTextToText =>
  info.supportsImagePrompts
    ? ModelPipeline.imageTextToText
    : ModelPipeline.textGeneration;

export const appleFoundationModel = (
  info: AppleModelInfo,
  variant?: AppleModelVariant,
): Model => {
  const parameterCountBillions = appleParameterCountBillions(variant);
  const toolCalling = appleModelSupportsToolCalling(parameterCountBillions);

  return {
    id: APPLE_FOUNDATION_MODEL_ID,
    name: 'Apple Intelligence',
    sizeGB: 0,
    parameterCountBillions,
    author: 'Apple',
    family: 'apple',
    thinking: info.supportsReasoning,
    toolCalling,
    huggingfaceUrl: '',
    parts: [],
    pipeline: appleChatPipeline(info),
    tags: toolCalling ? [AGENTIC_TAG] : [],
    languages: info.supportedLanguages,
    supportedFileFormat: [],
  };
};

const AVAILABILITY: Record<AppleAvailability, SystemModelAvailability> = {
  available: 'available',
  modelNotReady: 'preparing',
  systemNotReady: 'preparing',
  unknown: 'unknown',
  appleIntelligenceNotEnabled: 'turnedOff',
  deviceNotEligible: 'deviceNotEligible',
  unsupportedOS: 'unsupportedOS',
  missingEntitlement: 'other',
};

export const appleSystemModelAvailability = (
  availability: AppleAvailability,
): SystemModelAvailability => AVAILABILITY[availability] ?? 'unknown';

export const checkAppleSystemModel = async (
  spec: SystemModelSpec,
): Promise<SystemModelCheck> => {
  if (Platform.OS !== 'ios') {
    return { availability: 'unsupportedOS' };
  }

  const info = await getAppleModelInfo(spec.key);
  const availability = appleSystemModelAvailability(info.availability);

  if (availability !== 'available') {
    return { availability };
  }

  const variant =
    spec.id === APPLE_FOUNDATION_MODEL_ID
      ? await getAppleModelVariant()
      : undefined;

  return {
    availability,
    model: {
      ...appleFoundationModel(info, variant),
      id: spec.id,
      name: spec.name,
    },
  };
};

export const appleSystemModelRuntime: SystemModelRuntime = {
  check: checkAppleSystemModel,
};
