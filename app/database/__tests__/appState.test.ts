import { haptics } from 'helpers';

import { getStorage } from '../storage';
import {
  hydrateAppState,
  getAppState,
  setAppState,
  subscribeAppState,
  DEFAULT_ASSISTANT_CONFIG,
  MIN_CONTEXT_SIZE,
} from '../appState';

const APP_STATE = 'appState';

const storage = getStorage() as any;

beforeEach(async () => {
  storage.getItem.mockReset().mockResolvedValue(undefined);
  storage.setItem.mockReset().mockResolvedValue(undefined);
  // Re-hydrating from an empty storage resets the in-memory state.
  await hydrateAppState();
});

describe('hydrateAppState', () => {
  test('loads the persisted state into memory', async () => {
    storage.getItem.mockResolvedValue(
      '{"modelIdInUse":7,"conversationIdInUse":3}',
    );

    await hydrateAppState();

    expect(storage.getItem).toHaveBeenCalledWith(APP_STATE);
    expect(getAppState()).toEqual({ modelIdInUse: 7, conversationIdInUse: 3 });
  });

  test('defaults to an empty state when nothing is stored', () => {
    expect(getAppState()).toEqual({});
  });

  test('defaults to an empty state when the stored value is corrupt', async () => {
    storage.getItem.mockResolvedValue('not json');

    await hydrateAppState();

    expect(getAppState()).toEqual({});
  });

  test('fills in fields missing from a stale persisted assistantConfig with current defaults', async () => {
    // Simulates a config persisted by an older app version, before a field
    // was added/renamed (e.g. contextSize did not exist yet).
    storage.getItem.mockResolvedValue(
      JSON.stringify({
        assistantConfig: { temperature: 0.5, maxTokens: 4000 },
      }),
    );

    await hydrateAppState();

    expect(getAppState().assistantConfig).toEqual({
      ...DEFAULT_ASSISTANT_CONFIG,
      temperature: 0.5,
      maxTokens: 4000,
    });
  });

  test.each([
    [500, MIN_CONTEXT_SIZE],
    [MIN_CONTEXT_SIZE, MIN_CONTEXT_SIZE],
    [12000, 12000],
  ])('loads a stored context size of %i as %i', async (stored, expected) => {
    storage.getItem.mockResolvedValue(
      JSON.stringify({
        assistantConfig: { ...DEFAULT_ASSISTANT_CONFIG, contextSize: stored },
      }),
    );

    await hydrateAppState();

    expect(getAppState().assistantConfig?.contextSize).toBe(expected);
  });
});

describe('setAppState', () => {
  // Guards the hand-rolled no-op comparison: a key missing from it makes every
  // write of that key silently vanish (not persisted, not notified). The voice
  // slot is the newest key, so pin it explicitly.
  test('a ttsModelIdInUse-only change persists and notifies subscribers', async () => {
    const listener = jest.fn();
    const unsubscribe = subscribeAppState(listener);

    await setAppState({ ttsModelIdInUse: 7 });

    expect(getAppState()).toEqual({ ttsModelIdInUse: 7 });
    expect(storage.setItem).toHaveBeenCalledWith(
      APP_STATE,
      JSON.stringify({ ttsModelIdInUse: 7 }),
    );
    expect(listener).toHaveBeenCalledWith({ ttsModelIdInUse: 7 }, {});
    unsubscribe();
  });

  test('merges the patch and persists the state as JSON', async () => {
    await setAppState({ modelIdInUse: 1 });
    await setAppState({ conversationIdInUse: 2 });

    expect(getAppState()).toEqual({ modelIdInUse: 1, conversationIdInUse: 2 });
    expect(storage.setItem).toHaveBeenLastCalledWith(
      APP_STATE,
      '{"modelIdInUse":1,"conversationIdInUse":2}',
    );
  });

  test('updates both ids in a single write', async () => {
    await setAppState({ modelIdInUse: 1, conversationIdInUse: 2 });

    expect(storage.setItem).toHaveBeenCalledTimes(1);
    expect(getAppState()).toEqual({ modelIdInUse: 1, conversationIdInUse: 2 });
  });

  test('drops a cleared id from the persisted JSON', async () => {
    await setAppState({ modelIdInUse: 1, conversationIdInUse: 2 });
    await setAppState({ conversationIdInUse: undefined });

    expect(getAppState().conversationIdInUse).toBeUndefined();
    expect(storage.setItem).toHaveBeenLastCalledWith(
      APP_STATE,
      '{"modelIdInUse":1}',
    );
  });

  test('persists assistant config changes', async () => {
    const assistantConfig = {
      temperature: 1.2,
      systemPrompt: 'Be brief.',
      thinking: false,
      toolCalling: true,
      contextSize: 2000,
      messageStarters: false,
      ttsVoice: 'M1',
      ttsLanguage: 'en',
    };

    await setAppState({ assistantConfig });

    expect(getAppState().assistantConfig).toEqual(assistantConfig);
    expect(storage.setItem).toHaveBeenCalledTimes(1);
  });

  test('does not persist an assistant config equal in value', async () => {
    const assistantConfig = {
      temperature: 1.2,
      systemPrompt: 'Be brief.',
      thinking: false,
      toolCalling: true,
      contextSize: 2000,
      messageStarters: false,
      ttsVoice: 'M1',
      ttsLanguage: 'en',
    };
    await setAppState({ assistantConfig });
    storage.setItem.mockClear();

    await setAppState({ assistantConfig: { ...assistantConfig } });

    expect(storage.setItem).not.toHaveBeenCalled();
  });

  test('does not persist when nothing changes', async () => {
    await setAppState({ modelIdInUse: 5 });
    storage.setItem.mockClear();

    await setAppState({ modelIdInUse: 5 });

    expect(storage.setItem).not.toHaveBeenCalled();
  });
});

// The buzz confirms the one change the user waits on — swapping the chat model
// tears the session down and reloads it. It used to sit inside the listener
// loop, so a single selection fired once per mounted useAppState consumer.
describe('setAppState haptics', () => {
  let medium: jest.SpyInstance;

  beforeEach(() => {
    medium = jest.spyOn(haptics, 'medium').mockImplementation(() => undefined);
  });

  afterEach(() => {
    medium.mockRestore();
  });

  test('buzzes once for a chat model change, however many subscribers', async () => {
    const unsubA = subscribeAppState(jest.fn());
    const unsubB = subscribeAppState(jest.fn());
    const unsubC = subscribeAppState(jest.fn());

    await setAppState({ modelIdInUse: 3 });

    expect(medium).toHaveBeenCalledTimes(1);
    unsubA();
    unsubB();
    unsubC();
  });

  test('stays silent for the voice slots, which load in the background', async () => {
    await setAppState({ ttsModelIdInUse: 9 });
    await setAppState({ sttModelIdInUse: 11 });
    await setAppState({ vadModelIdInUse: 12 });

    expect(medium).not.toHaveBeenCalled();
  });

  test('stays silent for a conversation or config change', async () => {
    await setAppState({ modelIdInUse: 3 });
    medium.mockClear();

    await setAppState({ conversationIdInUse: 7 });
    await setAppState({
      assistantConfig: { ...DEFAULT_ASSISTANT_CONFIG, temperature: 0.9 },
    });

    expect(medium).not.toHaveBeenCalled();
  });
});

describe('subscribeAppState', () => {
  test('notifies subscribers with the next and previous state', async () => {
    await setAppState({ modelIdInUse: 1, conversationIdInUse: 2 });
    const listener = jest.fn();
    const unsubscribe = subscribeAppState(listener);

    await setAppState({ conversationIdInUse: 3 });

    expect(listener).toHaveBeenCalledWith(
      { modelIdInUse: 1, conversationIdInUse: 3 },
      { modelIdInUse: 1, conversationIdInUse: 2 },
    );
    unsubscribe();
  });

  test('notifies every active subscriber', async () => {
    const a = jest.fn();
    const b = jest.fn();
    const unsubA = subscribeAppState(a);
    const unsubB = subscribeAppState(b);

    await setAppState({ modelIdInUse: 1 });

    expect(a).toHaveBeenCalledTimes(1);
    expect(b).toHaveBeenCalledTimes(1);
    unsubA();
    unsubB();
  });

  test('a throwing listener does not block the others', async () => {
    const throwing = jest.fn(() => {
      throw new Error('subscriber boom');
    });
    const healthy = jest.fn();
    const unsubThrowing = subscribeAppState(throwing);
    const unsubHealthy = subscribeAppState(healthy);

    await expect(setAppState({ modelIdInUse: 1 })).resolves.toBeUndefined();

    expect(throwing).toHaveBeenCalledTimes(1);
    expect(healthy).toHaveBeenCalledTimes(1);
    unsubThrowing();
    unsubHealthy();
  });

  test('stops notifying after unsubscribe', async () => {
    const listener = jest.fn();
    const unsubscribe = subscribeAppState(listener);

    unsubscribe();
    await setAppState({ modelIdInUse: 9 });

    expect(listener).not.toHaveBeenCalled();
  });

  test('does not notify when the state is unchanged', async () => {
    await setAppState({ modelIdInUse: 5 });
    const listener = jest.fn();
    const unsubscribe = subscribeAppState(listener);

    await setAppState({ modelIdInUse: 5 });

    expect(listener).not.toHaveBeenCalled();
    unsubscribe();
  });
});
