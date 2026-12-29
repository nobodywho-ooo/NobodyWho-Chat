import { type TFunction } from 'i18next';

import { chatEngineErrorKind } from './ai/chatEngine';

export const chatFailureMessage = (t: TFunction, error: unknown): string => {
  switch (chatEngineErrorKind(error)) {
    case 'refused':
      return t('screens.chat.generation.refused');
    case 'contextExceeded':
      return t('screens.chat.generation.contextExceeded');
    case 'contextTooSmall':
      return t('screens.chat.generation.contextTooSmall');
    case 'rateLimited':
      return t('screens.chat.generation.rateLimited');
    case 'unavailable':
      return t('screens.chat.generation.unavailable');
    default:
      return t('screens.chat.generation.failed');
  }
};
