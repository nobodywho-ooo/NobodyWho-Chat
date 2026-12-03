import { Platform } from 'react-native';
import { getAppState, setAppState } from 'database';
import {
  getAllModels,
  getModelById,
  getModelDownloads,
  insertModel,
} from 'repositories';
import { AGENTIC_TAG, log } from 'helpers';
import {
  APPLE_FOUNDATION_MODEL_ID,
  Model,
  ModelPipeline,
  ModelSlot,
  isChatPipeline,
  isSystemModel,
} from 'types';

import {
  AppleModelVariant,
  appleParameterCountBillions,
  getAppleModelVariant,
} from './ai/apple/appleModelVariant';
import { AppleModelInfo, getAppleModelInfo } from './ai/apple/nativeAppleLLM';
import {
  releaseSlots,
  selectModel,
  selectModelIfSlotFree,
} from './modelSelection';

// Models the OS ships. They get a `models` row like a finished download (so
// conversations can reference them and every model list shows them), written
// at launch once the OS says the model is usable. The row is never deleted:
// ON DELETE CASCADE would take the conversations with it — so a row alone
// doesn't mean usable; availability is what syncSystemModels found this launch.

export const appleFoundationModel = (
  info: AppleModelInfo,
  variant?: AppleModelVariant,
): Model => ({
  id: APPLE_FOUNDATION_MODEL_ID,
  name: 'Apple Intelligence',
  sizeGB: 0,
  // 3B (AFM 3 Core) or 20B (AFM 3 Core Advanced, on Apple's most capable
  // hardware) as the OS reports it; 0 (label hidden) when it can't say.
  parameterCountBillions: appleParameterCountBillions(variant),
  author: 'Apple',
  family: 'apple',
  // Reasoning depends on the OS (iOS 27+); the loaded engine reports it.
  thinking: info.supportsReasoning,
  toolCalling: true,
  huggingfaceUrl: '',
  parts: [],
  pipeline: ModelPipeline.textGeneration,
  tags: [AGENTIC_TAG],
  languages: info.supportedLanguages,
  supportedFileFormat: [],
});

// The usable system model found this launch, if any.
let availableSystemModel: Model | undefined;

export const getAvailableSystemModel = (): Model | undefined =>
  availableSystemModel;

// Called during startup, before onboarding is decided. Writes the row of a
// usable system model and reports whether there is one. When it stopped being
// usable (Apple Intelligence switched off) it lets go of the chat slot, so the
// app falls back to onboarding or the select-a-model flow instead of failing
// every load. Taking the slot is left to selectSystemModelIfSlotFree, once
// onboarding had its say.
export const syncSystemModels = async (): Promise<boolean> => {
  availableSystemModel = undefined;

  if (Platform.OS !== 'ios') {
    return false;
  }

  try {
    const info = await getAppleModelInfo();

    if (info.availability === 'available') {
      const model = appleFoundationModel(info, await getAppleModelVariant());
      await insertModel(model);
      availableSystemModel = model;
      return true;
    }

    if (
      getAppState().modelIdInUse === APPLE_FOUNDATION_MODEL_ID &&
      (await getModelById(APPLE_FOUNDATION_MODEL_ID)) !== undefined
    ) {
      log(
        `syncSystemModels: Apple Foundation Models ${info.availability}, releasing the chat slot`,
      );
      await releaseSlots([ModelSlot.chat]);
    }
  } catch (error) {
    log('syncSystemModels failed', error, { capture: true });
  }

  return false;
};

// Gives an empty chat slot to the usable system model — unless a chat model is
// on its way: the slot is what a finished download takes (selectModelIfSlotFree),
// so a model picked in onboarding must find it free.
export const selectSystemModelIfSlotFree = async (): Promise<boolean> => {
  const model = availableSystemModel;

  if (!model || getAppState().modelIdInUse !== undefined) {
    return false;
  }

  try {
    const downloads = await getModelDownloads();

    if (
      downloads.some(({ model: queued }) => isChatPipeline(queued.pipeline))
    ) {
      return false;
    }

    return await selectModelIfSlotFree(model);
  } catch (error) {
    log('selectSystemModelIfSlotFree failed', error, { capture: true });
    return false;
  }
};

export const BONSAI_4B_MODEL_ID = 15;

//TODO: delete in future version
export const switchFromBonsai4bOnce = async (): Promise<boolean> => {
  const model = availableSystemModel;
  const { modelIdInUse, switchedFromBonsai4b } = getAppState();

  if (
    !model ||
    switchedFromBonsai4b === true ||
    modelIdInUse !== BONSAI_4B_MODEL_ID
  ) {
    return false;
  }

  try {
    const downloadedChatModels = (await getAllModels()).filter(
      candidate =>
        isChatPipeline(candidate.pipeline) && !isSystemModel(candidate),
    );

    if (
      downloadedChatModels.length !== 1 ||
      downloadedChatModels[0].id !== BONSAI_4B_MODEL_ID
    ) {
      return false;
    }

    await selectModel(model);
    await setAppState({ switchedFromBonsai4b: true });
    log('switchFromBonsai4bOnce: switched the chat slot to the system model');
    return true;
  } catch (error) {
    log('switchFromBonsai4bOnce failed', error, { capture: true });
    return false;
  }
};
