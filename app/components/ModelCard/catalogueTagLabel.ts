import { type TFunction } from 'i18next';

const TAG_KEYS: Record<string, string> = {
  'Agentic capabilities': 'agentic',
  'Any language': 'anyLanguage',
  Clever: 'clever',
  Danish: 'danish',
  European: 'european',
  Experimental: 'experimental',
  'Great First Pick': 'greatFirstPick',
  'Hands-free': 'handsFree',
  'Needs big context size': 'needsBigContext',
  Powerful: 'powerful',
  Recommended: 'recommended',
  'Simple tasks': 'simpleTasks',
};

export const catalogueTagLabel = (tag: string, t: TFunction): string => {
  const key = TAG_KEYS[tag];

  return key ? t(`components.modelCard.tags.${key}`) : tag;
};
