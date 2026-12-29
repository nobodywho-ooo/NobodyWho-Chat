import { haptics, log } from 'helpers';
import { MODEL_SLOTS, ModelSlot, modelSlotSpec } from 'types';
import { getStorage } from './storage';

const APP_STATE = 'appState';

const CHAT_SLOT_KEY = modelSlotSpec(ModelSlot.chat).appStateKey;

export type AssistantConfig = {
  temperature: number;
  systemPrompt: string;
  thinking: boolean;
  toolCalling: boolean;
  contextSize: number;
  messageStarters: boolean;
  ttsVoice?: string;
  ttsLanguage?: string;
  sttLanguage?: string;
};

export const MIN_CONTEXT_SIZE = 2000;

export const DEFAULT_ASSISTANT_CONFIG: AssistantConfig = {
  temperature: 0.8,
  systemPrompt: 'You are a helpful assistant running on a smartphone.',
  thinking: true,
  toolCalling: true,
  contextSize: 8000,
  messageStarters: false,
};

export type AppState = {
  modelIdInUse?: number;
  ttsModelIdInUse?: number;
  sttModelIdInUse?: number;
  vadModelIdInUse?: number;
  embeddingModelIdInUse?: number;
  conversationIdInUse?: number;
  assistantConfig?: AssistantConfig;
  switchedFromBonsai4b?: boolean; //TODO: delete in future version
};

function sameAssistantConfig(
  a: AssistantConfig | undefined,
  b: AssistantConfig | undefined,
): boolean {
  if (a === b) {
    return true;
  }
  if (a === undefined || b === undefined) {
    return false;
  }

  return (
    a.temperature === b.temperature &&
    a.systemPrompt === b.systemPrompt &&
    a.thinking === b.thinking &&
    a.toolCalling === b.toolCalling &&
    a.contextSize === b.contextSize &&
    a.messageStarters === b.messageStarters &&
    a.ttsVoice === b.ttsVoice &&
    a.ttsLanguage === b.ttsLanguage &&
    a.sttLanguage === b.sttLanguage
  );
}

type AppStateListener = (next: AppState, prev: AppState) => void;

let _state: AppState = {};
const _listeners = new Set<AppStateListener>();

const isAppStateShape = (value: unknown): value is AppState =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

export async function hydrateAppState(): Promise<void> {
  const raw = await getStorage().getItem(APP_STATE);

  try {
    const parsed = raw !== undefined ? JSON.parse(raw) : {};

    _state = isAppStateShape(parsed) ? parsed : {};

    // Fall back if fields added/renamed. Inside the try because it reads the
    // parsed value: a malformed store must land on the empty default here, not
    // throw out of hydration and strand the app on the error screen.
    if (isAppStateShape(_state.assistantConfig)) {
      _state.assistantConfig = {
        ...DEFAULT_ASSISTANT_CONFIG,
        ..._state.assistantConfig,
      };
      // Versions up to 1.6.2 let the context go down to 500.
      _state.assistantConfig.contextSize = Math.max(
        MIN_CONTEXT_SIZE,
        _state.assistantConfig.contextSize,
      );
    } else if (_state.assistantConfig !== undefined) {
      _state.assistantConfig = DEFAULT_ASSISTANT_CONFIG;
    }
  } catch {
    _state = {};
  }
}

export function getAppState(): AppState {
  return _state;
}

export function subscribeAppState(listener: AppStateListener): () => void {
  _listeners.add(listener);
  return () => {
    _listeners.delete(listener);
  };
}

export async function setAppState(patch: Partial<AppState>): Promise<void> {
  const prev = _state;
  const next = { ...prev, ...patch };

  if (
    MODEL_SLOTS.every(
      ({ appStateKey }) => next[appStateKey] === prev[appStateKey],
    ) &&
    next.conversationIdInUse === prev.conversationIdInUse &&
    next.switchedFromBonsai4b === prev.switchedFromBonsai4b &&
    sameAssistantConfig(next.assistantConfig, prev.assistantConfig)
  ) {
    return;
  }

  _state = next;

  await getStorage().setItem(APP_STATE, JSON.stringify(next));

  if (
    next[CHAT_SLOT_KEY] !== prev[CHAT_SLOT_KEY] &&
    next[CHAT_SLOT_KEY] !== undefined
  ) {
    haptics.medium();
  }

  // One throwing listener must not starve the others or reject setAppState.
  _listeners.forEach(listener => {
    try {
      listener(next, prev);
    } catch (error) {
      log('appState listener error', error, { capture: true });
    }
  });
}
