import { getAppState } from 'database';
import { getAllModels, getModelDownloads } from 'repositories';
import { log } from 'helpers';
import { isChatPipeline, isSystemModel } from 'types';

import { getSystemModelStates } from './systemModels';

// Onboarding shows when no downloaded chat model is selected, installed or in
// download — and never with a usable system model (Apple Intelligence): the
// app starts on it instead (selectSystemModelIfSlotFree). The system model's
// row is not enough to go by: it stays when Apple Intelligence is switched
// off, so availability comes from syncSystemModels. One that is only getting
// ready (as after an OS update bringing a new model) counts too: the chat
// shows NoModelDownloadedScreen meanwhile rather than pushing a download, and
// the model takes the chat slot once usable.
export async function needsOnboarding(
  systemModelAvailable: boolean,
): Promise<boolean> {
  if (
    systemModelAvailable ||
    Object.values(getSystemModelStates()).some(
      ({ status, availability }) =>
        status === 'preparing' && availability !== 'unknown',
    )
  ) {
    return false;
  }

  const { modelIdInUse } = getAppState();

  if (modelIdInUse !== undefined && !isSystemModel({ id: modelIdInUse })) {
    return false;
  }

  try {
    const [models, downloads] = await Promise.all([
      getAllModels(),
      getModelDownloads(),
    ]);

    const hasDownloadedChatModel =
      models.some(
        model => isChatPipeline(model.pipeline) && !isSystemModel(model),
      ) || downloads.some(download => isChatPipeline(download.model.pipeline));

    return !hasDownloadedChatModel;
  } catch (error) {
    log('needsOnboarding failed', error, { capture: true });
    return false;
  }
}
