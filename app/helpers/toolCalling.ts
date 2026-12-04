import type { ChatEngine } from '../services/ai/chatEngine';

import { log } from './log';

// Per turn, like thinking: a web-search turn answers from the fetched sources
// alone, so it withholds the tools even when tool calling is on in settings.
export const applyToolCalling = async (
  chat: ChatEngine,
  enabled: boolean,
): Promise<void> => {
  try {
    await chat.setToolsEnabled(enabled);
  } catch (error) {
    log('applyToolCalling failed', error);
  }
};
