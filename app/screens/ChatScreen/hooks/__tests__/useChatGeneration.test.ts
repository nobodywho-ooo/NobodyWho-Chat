import { act, renderHook, waitFor } from '@testing-library/react-native';

import { buildModel } from 'jest/factories/model';
import { setAppState } from 'database';
import { getConversationDigest, insertMessage } from 'repositories';
import { prepareWebSearchTurn } from 'services';
import type { ChatEngine, ChatTokenStream, WebSearchTurn } from 'services';

import { useChatGeneration } from '../useChatGeneration';
import type { Attachments } from '../useAttachments';

jest.mock('repositories', () => ({
  insertConversation: jest.fn(),
  insertMessage: jest.fn(),
  getConversationDigest: jest.fn(),
  setConversationDigest: jest.fn(() => Promise.resolve()),
}));

// The real web-search module, with the search itself driven by the tests.
jest.mock('services', () => ({
  ...jest.requireActual('services/webSearch'),
  prepareWebSearchTurn: jest.fn(),
  subscribeToolInvocations: () => () => {},
  chatEngineErrorKind: () => undefined,
  chatFailureMessage: () => 'failed',
}));

const mockInsertMessage = insertMessage as jest.Mock;
const mockGetConversationDigest = getConversationDigest as jest.Mock;
const mockPrepareWebSearchTurn = prepareWebSearchTurn as jest.Mock;

const TURN_CONVERSATION = 7;
const OTHER_CONVERSATION = 8;

const deferred = () => {
  let resolve!: () => void;
  const promise = new Promise<void>(settle => {
    resolve = settle;
  });

  return { promise, resolve };
};

// An answer that streams `tokens`, each one only once `before` has resolved.
const streamOf = (
  tokens: string[],
  before: Promise<void> = Promise.resolve(),
): ChatTokenStream => ({
  async *[Symbol.asyncIterator]() {
    await before;
    yield* tokens;
  },
  completed: async () => tokens.join(''),
});

const mockChat = {
  ask: jest.fn(),
  complete: jest.fn(),
  stopGeneration: jest.fn(),
  getChatHistory: jest.fn(),
  setChatHistory: jest.fn(),
  getSystemPrompt: jest.fn(),
  setSystemPrompt: jest.fn(),
  getTemplateVariables: jest.fn(),
  setTemplateVariable: jest.fn(),
  setToolsEnabled: jest.fn(),
  getStats: jest.fn(),
  destroy: jest.fn(),
};

// Stable, like the slot's ref: a new object per render would re-run the hook's
// unmount effect, which stops the turn.
const chatRef = { current: mockChat as ChatEngine };

const attachments = {
  attachedDocuments: null,
  clearAttachmentsAfterSend: jest.fn(),
} as unknown as Attachments;

const renderGeneration = (webSearchEnabled: boolean) =>
  renderHook(() =>
    useChatGeneration({
      chat: chatRef,
      thinking: { enabled: false, open: undefined },
      ingestsImage: false,
      ingestsAudio: false,
      inputText: 'What changed?',
      setInputText: jest.fn(),
      setMessages: jest.fn(),
      conversationId: TURN_CONVERSATION,
      historyPending: false,
      setConversationId: jest.fn(),
      onConversationCreated: jest.fn(),
      attachments,
      messages: [],
      onTurnStart: jest.fn(),
      webSearch: {
        enabled: webSearchEnabled,
        chatModel: buildModel(0),
        embeddingModel: undefined,
        embeddingSlot: {
          create: jest.fn(),
          dispose: jest.fn(),
          borrow: jest.fn(),
        },
      },
    }),
  );

// What ChatRoot's switch does to the app state; its own stop and reload are
// left out, so nothing here stops the turn but the hook itself.
const switchConversation = () =>
  act(() => setAppState({ conversationIdInUse: OTHER_CONVERSATION }));

const persistedRoles = () =>
  mockInsertMessage.mock.calls.map(([message]) => message.role);

const borrowedWebTurn: WebSearchTurn = {
  prompt: 'What changed? (with sources)',
  sources: [],
  snapshot: {
    history: [
      { role: 'user', content: 'An earlier question' },
      { role: 'assistant', content: 'An earlier answer' },
    ],
    systemPrompt: 'Be brief.',
    templateVariables: { enable_thinking: false },
  },
  chatWasBorrowed: true,
  searchMs: 5,
};

beforeEach(async () => {
  Object.values(mockChat).forEach(mock => mock.mockReset());
  mockChat.ask.mockResolvedValue(streamOf(['An answer']));
  mockChat.complete.mockResolvedValue(streamOf(['An answer']));
  mockInsertMessage.mockReset().mockResolvedValue(1);
  mockGetConversationDigest.mockReset().mockResolvedValue(null);
  mockPrepareWebSearchTurn.mockReset();

  await setAppState({
    modelIdInUse: 0,
    conversationIdInUse: TURN_CONVERSATION,
  });
});

test('a turn left alone asks the model and stores the answer', async () => {
  const { result } = await renderGeneration(false);

  await act(() => result.current.handleSend());

  expect(mockChat.ask).toHaveBeenCalledWith('What changed?');
  expect(mockInsertMessage).toHaveBeenLastCalledWith(
    expect.objectContaining({
      conversationId: TURN_CONVERSATION,
      role: 'assistant',
      content: 'An answer',
    }),
  );
  expect(result.current.isStreaming).toBe(false);
});

// Each wait between the turn starting and it reaching the model. A switch
// there stops nothing (nobodywho clears a stop when the next turn starts), so
// before the fix the old question was asked over the history the switch was
// loading — or, with web search on, the planner's completion replaced it.
const preAskWaits: Array<[string, () => jest.Mock]> = [
  ['applying the thinking setting', () => mockChat.setTemplateVariable],
  ['applying the tool-calling setting', () => mockChat.setToolsEnabled],
  ['reading the conversation digest', () => mockGetConversationDigest],
];

describe.each([
  ['a plain turn', false],
  ['a web-search turn', true],
])('%s', (_kind, webSearchEnabled) => {
  test.each(preAskWaits)(
    'a switch while %s never reaches the model',
    async (_wait, waitedOn) => {
      const gate = deferred();
      waitedOn().mockImplementationOnce(() => gate.promise.then(() => null));

      const { result } = await renderGeneration(webSearchEnabled);
      let sending!: Promise<void>;
      await act(async () => {
        sending = result.current.handleSend();
      });
      await waitFor(() => expect(waitedOn()).toHaveBeenCalled());

      await switchConversation();
      gate.resolve();
      await act(() => sending);

      expect(mockPrepareWebSearchTurn).not.toHaveBeenCalled();
      expect(mockChat.ask).not.toHaveBeenCalled();
      expect(mockChat.complete).not.toHaveBeenCalled();
      // The history is the switch's to load.
      expect(mockChat.setChatHistory).not.toHaveBeenCalled();
      // The question stays stored with its conversation; no "stopped" notice,
      // which would land in a conversation no longer on screen.
      expect(persistedRoles()).toEqual(['user']);
      expect(result.current.isStreaming).toBe(false);
    },
  );
});

test('a switch while the borrowed chat is put back sends no completion', async () => {
  mockPrepareWebSearchTurn.mockResolvedValue(borrowedWebTurn);
  const gate = deferred();
  mockChat.setSystemPrompt.mockImplementationOnce(() => gate.promise);

  const { result } = await renderGeneration(true);
  let sending!: Promise<void>;
  await act(async () => {
    sending = result.current.handleSend();
  });
  await waitFor(() =>
    expect(mockChat.setSystemPrompt).toHaveBeenCalledWith('Be brief.'),
  );

  await switchConversation();
  gate.resolve();
  await act(() => sending);

  // Replaying the snapshot here would overwrite the history the switch loads
  // with the previous conversation's.
  expect(mockChat.complete).not.toHaveBeenCalled();
  expect(mockChat.ask).not.toHaveBeenCalled();
  expect(mockChat.setChatHistory).not.toHaveBeenCalled();
  expect(persistedRoles()).toEqual(['user']);
  expect(result.current.isStreaming).toBe(false);
});

test('a switch after the turn was sent stops the generation itself', async () => {
  // The answer starts only after the switch: the navigator's stop came before
  // nobodywho started the turn and was cleared, so the turn has to stop it.
  const answerStarts = deferred();
  mockChat.ask.mockResolvedValue(
    streamOf(['Never', ' shown'], answerStarts.promise),
  );

  const { result } = await renderGeneration(false);
  let sending!: Promise<void>;
  await act(async () => {
    sending = result.current.handleSend();
  });
  await waitFor(() => expect(mockChat.ask).toHaveBeenCalled());

  await switchConversation();
  answerStarts.resolve();
  await act(() => sending);

  expect(mockChat.stopGeneration).toHaveBeenCalled();
  expect(persistedRoles()).toEqual(['user']);
  expect(result.current.isStreaming).toBe(false);
});
