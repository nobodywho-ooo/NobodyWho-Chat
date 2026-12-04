import { AppState } from 'react-native';
import { getAppState, setAppState } from 'database';
import {
  getAllModels,
  getConversationById,
  getModelDownloads,
  insertModel,
} from 'repositories';
import { log } from 'helpers';
import {
  Model,
  ModelRuntime,
  ModelSlot,
  SYSTEM_MODELS,
  SystemModelAvailability,
  SystemModelCheck,
  SystemModelRuntime,
  SystemModelSpec,
  SystemRuntime,
  isChatPipeline,
  isSystemModel,
  systemModelSpec,
} from 'types';

import { appleSystemModelRuntime } from './ai/apple/appleSystemModel';
import {
  releaseSlots,
  selectModel,
  selectModelIfSlotFree,
} from './modelSelection';

// Models the OS ships (SYSTEM_MODELS). They get a `models` row like a finished
// download (so conversations can reference them and every model list shows
// them), written once the OS says the model is usable. The row is never
// deleted: ON DELETE CASCADE would take the conversations with it — so a row
// alone doesn't mean usable; that's the status below, asked of the OS at
// launch and on every return to the foreground (Apple Intelligence can be
// switched on or off, or finish downloading, while the app is away). Each
// runtime's check answers in SystemModelAvailability, so nothing here is
// specific to one OS.

// - available: usable now.
// - preparing: the OS is getting it ready (its assets downloading, as after an
//   OS update that brought a new model) or couldn't say. It comes back on its
//   own, and takes an empty chat slot back then.
// - unavailable: switched off, device not eligible, OS too old, or waiting for
//   the app to start its download (downloadable: downloadSystemModel). Needs
//   the user (or another device) to change.
// Both only differ in what the user is told: either way the model can't hold
// the chat slot.
export type SystemModelStatus = 'available' | 'preparing' | 'unavailable';

const PREPARING: readonly SystemModelAvailability[] = ['preparing', 'unknown'];

export const systemModelStatus = (
  availability: SystemModelAvailability,
): SystemModelStatus => {
  if (availability === 'available') {
    return 'available';
  }

  return PREPARING.includes(availability) ? 'preparing' : 'unavailable';
};

export interface SystemModelState {
  status: SystemModelStatus;
  availability: SystemModelAvailability;
}

export type SystemModelStates = Readonly<Record<number, SystemModelState>>;

let states: SystemModelStates = {};
let usableModels: Readonly<Record<number, Model>> = {};
const listeners = new Set<() => void>();

export const getSystemModelStates = (): SystemModelStates => states;

export const subscribeSystemModelStates = (
  listener: () => void,
): (() => void) => {
  listeners.add(listener);

  return () => {
    listeners.delete(listener);
  };
};

export const isModelUsable = (
  id: number,
  current: SystemModelStates = states,
): boolean =>
  systemModelSpec(id) === undefined || current[id]?.status === 'available';

export const getAvailableSystemModel = (): Model | undefined =>
  SYSTEM_MODELS.map(({ id }) => usableModels[id]).find(
    model => model !== undefined,
  );

const sameStates = (a: SystemModelStates, b: SystemModelStates): boolean =>
  SYSTEM_MODELS.every(
    ({ id }) =>
      a[id]?.status === b[id]?.status &&
      a[id]?.availability === b[id]?.availability,
  );

const SYSTEM_MODEL_RUNTIMES: Record<SystemRuntime, SystemModelRuntime> = {
  [ModelRuntime.appleFoundation]: appleSystemModelRuntime,
};

const checkSystemModel = (spec: SystemModelSpec): Promise<SystemModelCheck> =>
  SYSTEM_MODEL_RUNTIMES[spec.runtime].check(spec);

interface SystemModelUpdate {
  state: SystemModelState;
  model?: Model;
  failed?: boolean;
}

// Checks one system model and writes its row when usable.
const updateSystemModel = async (
  spec: SystemModelSpec,
): Promise<SystemModelUpdate> => {
  try {
    const { availability, model } = await checkSystemModel(spec);

    if (model) {
      await insertModel(model);
    }

    return {
      state: { status: systemModelStatus(availability), availability },
      model,
    };
  } catch (error) {
    log(`refreshSystemModels: ${spec.key} failed`, error, { capture: true });

    return {
      state: states[spec.id] ?? {
        status: 'preparing',
        availability: 'unknown',
      },
      model: usableModels[spec.id],
      failed: true,
    };
  }
};

// The conversation open on a system model when it had to let go of the chat
// slot. Often the model is only briefly unusable (getting ready after an OS
// update, switched off and back on), so when it takes the slot back
// (selectSystemModelIfSlotFree) it reopens there rather than on a new chat.
// In memory only: after a relaunch the drawer still lists the conversation.
let parkedConversation: { modelId: number; conversationId: number } | undefined;

// Lets go of the chat slot held by a system model the OS can't run now: a
// model in the slot is one the chat tries to load. Never throws.
export const releaseChatSlotIfUnusable = async (): Promise<void> => {
  const { modelIdInUse, conversationIdInUse } = getAppState();

  if (modelIdInUse === undefined || isModelUsable(modelIdInUse)) {
    return;
  }

  try {
    log(
      `systemModels: system model ${modelIdInUse} ${states[modelIdInUse]?.availability}, releasing the chat slot`,
    );

    parkedConversation =
      conversationIdInUse === undefined
        ? undefined
        : { modelId: modelIdInUse, conversationId: conversationIdInUse };

    await releaseSlots([ModelSlot.chat]);
  } catch (error) {
    log('systemModels: releasing the chat slot failed', error, {
      capture: true,
    });
  }
};

const releaseUnusableChatModel = async (failed: number[]): Promise<void> => {
  const { modelIdInUse } = getAppState();

  // A check that failed says nothing about the model: keep the slot.
  if (modelIdInUse !== undefined && failed.includes(modelIdInUse)) {
    return;
  }

  await releaseChatSlotIfUnusable();
};

// The parked conversation of `modelId`, if it still exists and is its own.
const takeParkedConversation = async (
  modelId: number,
): Promise<number | undefined> => {
  const parked = parkedConversation;
  parkedConversation = undefined;

  if (parked?.modelId !== modelId) {
    return undefined;
  }

  const conversation = await getConversationById(parked.conversationId);

  return conversation?.modelId === modelId ? conversation.id : undefined;
};

const notifyListeners = (): void => {
  listeners.forEach(listener => {
    try {
      listener();
    } catch (error) {
      log('systemModels listener error', error, { capture: true });
    }
  });
};

// One refresh: asks the OS about every system model, writes the rows of the
// usable ones, lets go of the chat slot held by one that isn't
// (releaseUnusableChatModel) and publishes the statuses.
const runRefresh = async (): Promise<void> => {
  const results = await Promise.all(SYSTEM_MODELS.map(updateSystemModel));
  const nextStates: Record<number, SystemModelState> = {};
  const nextModels: Record<number, Model> = {};
  const failed: number[] = [];

  SYSTEM_MODELS.forEach(({ id }, index) => {
    const { state, model, failed: checkFailed } = results[index];
    nextStates[id] = state;

    if (model) {
      nextModels[id] = model;
    }

    if (checkFailed) {
      failed.push(id);
    }
  });

  usableModels = nextModels;

  const changed = !sameStates(states, nextStates);

  if (changed) {
    states = nextStates;
  }

  await releaseUnusableChatModel(failed);

  if (changed) {
    notifyListeners();
  }
};

let refreshInFlight: Promise<void> | undefined;

export const refreshSystemModels = (): Promise<void> => {
  if (!refreshInFlight) {
    refreshInFlight = runRefresh().finally(() => {
      refreshInFlight = undefined;
    });
  }

  return refreshInFlight;
};

// Called during startup, before onboarding is decided. Refreshes the system
// models (letting go of a chat slot held by one the OS won't run) and reports whether one is usable.
export const syncSystemModels = async (): Promise<boolean> => {
  await refreshSystemModels();

  return getAvailableSystemModel() !== undefined;
};

// Keeps the statuses current while the app runs: the OS state can change
// while the app is in the background. With takeFreeSlot (not while onboarding
// shows: it picks the model), a system model that became usable takes an
// empty chat slot, as at launch. Returns the unsubscribe.
export const watchSystemModels = ({
  takeFreeSlot,
}: {
  takeFreeSlot: boolean;
}): (() => void) => {
  const subscription = AppState.addEventListener('change', async next => {
    if (next !== 'active') {
      return;
    }

    await refreshSystemModels();

    if (takeFreeSlot) {
      await selectSystemModelIfSlotFree();
    }
  });

  return () => subscription.remove();
};

// Starts the download of a 'downloadable' system model, for a runtime whose OS
// leaves it to the app, and waits for it: the model then shows as getting
// ready, and takes an empty chat slot once done. False when there's nothing to
// download or the download failed.
export const downloadSystemModel = async (id: number): Promise<boolean> => {
  const spec = systemModelSpec(id);
  const download = spec && SYSTEM_MODEL_RUNTIMES[spec.runtime].download;

  if (!spec || !download || states[id]?.availability !== 'downloadable') {
    return false;
  }

  try {
    const done = download(spec);
    await refreshSystemModels();
    await done;
  } catch (error) {
    log(`downloadSystemModel: ${spec.key} failed`, error, { capture: true });
    await refreshSystemModels();
    return false;
  }

  await refreshSystemModels();
  await selectSystemModelIfSlotFree();

  return isModelUsable(id);
};

// Gives an empty chat slot to the usable system model — unless a chat model is
// on its way: the slot is what a finished download takes (selectModelIfSlotFree),
// so a model picked in onboarding must find it free.
export const selectSystemModelIfSlotFree = async (): Promise<boolean> => {
  const model = getAvailableSystemModel();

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

    const conversationId = await takeParkedConversation(model.id);

    // Back where the user was: one write, so the chat loads the model and the
    // conversation together. The slot was checked free above.
    if (conversationId !== undefined) {
      if (getAppState().modelIdInUse !== undefined) {
        return false;
      }

      await setAppState({
        modelIdInUse: model.id,
        conversationIdInUse: conversationId,
      });

      return true;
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
  const model = getAvailableSystemModel();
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
