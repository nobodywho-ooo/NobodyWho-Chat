import { type TFunction } from 'i18next';
import { systemModelSpec } from 'types';

import type { SystemModelState } from './systemModels';

export const systemModelUnavailableText = (
  t: TFunction,
  modelId: number,
  state: SystemModelState | undefined,
): { title: string; message: string } => {
  const model = systemModelSpec(modelId)?.name ?? '';
  const preparing = state?.status === 'preparing';

  if (preparing) {
    return {
      title: t('screens.systemModelUnavailable.titlePreparing', { model }),
      message: t('screens.systemModelUnavailable.preparing'),
    };
  }

  if (state?.availability === 'downloadable') {
    return {
      title: t('screens.systemModelUnavailable.titleDownloadable', { model }),
      message: t('screens.systemModelUnavailable.downloadable', { model }),
    };
  }

  const title = t('screens.systemModelUnavailable.titleUnavailable', {
    model,
  });

  switch (state?.availability) {
    case 'turnedOff':
      return {
        title,
        message: t('screens.systemModelUnavailable.turnedOff', { model }),
      };
    case 'deviceNotEligible':
      return {
        title,
        message: t('screens.systemModelUnavailable.notEligible', { model }),
      };
    case 'unsupportedOS':
      return {
        title,
        message: t('screens.systemModelUnavailable.unsupportedOS', { model }),
      };
    default:
      return { title, message: t('screens.systemModelUnavailable.other') };
  }
};
