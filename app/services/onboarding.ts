import { getAppState } from 'database';
import { getAllModels, getModelDownloads } from 'repositories';
import { log } from 'helpers';
import { isChatPipeline, isSystemModel } from 'types';

// Onboarding shows when no downloaded chat model is selected, installed or in
// download, and then:
// - with a usable system model (Apple Intelligence): once. It offers that
//   model next to the downloads, and is remembered as seen when left.
// - without one: every launch, seen or not — there is nothing to chat with.
// The system model's row is not enough to go by: it stays when Apple
// Intelligence is switched off, so availability comes from syncSystemModels.
export async function needsOnboarding(
  systemModelAvailable: boolean,
): Promise<boolean> {
  const { modelIdInUse, onboardingSeen } = getAppState();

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

    if (hasDownloadedChatModel) {
      return false;
    }

    return systemModelAvailable ? onboardingSeen !== true : true;
  } catch (error) {
    log('needsOnboarding failed', error, { capture: true });
    return false;
  }
}
