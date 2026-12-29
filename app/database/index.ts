import {
  getDatabase,
  closeDatabase,
  initDatabase,
  resetDatabase,
} from './database';
import { getStorage } from './storage';
import {
  hydrateAppState,
  getAppState,
  setAppState,
  subscribeAppState,
  DEFAULT_ASSISTANT_CONFIG,
  MIN_CONTEXT_SIZE,
} from './appState';

export type { AppState, AssistantConfig } from './appState';

export {
  getDatabase,
  closeDatabase,
  initDatabase,
  resetDatabase,
  getStorage,
  hydrateAppState,
  getAppState,
  setAppState,
  subscribeAppState,
  DEFAULT_ASSISTANT_CONFIG,
  MIN_CONTEXT_SIZE,
};
