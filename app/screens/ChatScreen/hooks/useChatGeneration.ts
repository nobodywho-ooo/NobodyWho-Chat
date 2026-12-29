import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Prompt } from 'react-native-nobodywho';
import { KeyboardController } from 'react-native-keyboard-controller';

import {
  ChatMessage,
  DisplayMessage,
  Model,
  ToolInvocation,
  WebSource,
} from 'types';
import { getAppState, subscribeAppState } from 'database';
import { streamedMessageStore } from 'hooks';
import {
  getConversationDigest,
  insertConversation,
  insertMessage,
  setConversationDigest,
} from 'repositories';
import {
  ANSWER_RECHECK_TIME_BUDGET_MS,
  ChatEngine,
  ChatTokenStream,
  EmbeddingSlotAccess,
  NEW_CHAT_KEY,
  WebSearchTurn,
  planAnswerRecheck,
  prepareWebSearchTurn,
  restoreChatForTurn,
  restoreWebSearchTurn,
  runAnswerRecheck,
  isWebSearchReady,
  settleConversationDigest,
  stripCitations,
  updateConversationDigestInBackground,
  subscribeToolInvocations,
  chatEngineErrorKind,
  useWebSearchStore,
} from 'services';
import {
  applyThinking,
  applyToolCalling,
  computeGenerationMetrics,
  createThinkOpenWriter,
  hasMessageContent,
  haptics,
  log,
  parseThinking,
  resolveMessageDocumentPath,
} from 'helpers';
import { useAppState } from 'hooks';
import type { ImplicitThinkOpen } from 'helpers';

import { Attachments } from './useAttachments';

type PersistOutcome = 'written' | 'gone' | 'failed';

// Identities for messages the screen is still holding optimistically, before
// they come back from the database with a row id (see DisplayMessage.uid).
// A counter rather than a random id: uniqueness only has to hold within one
// list at one moment, which a counter gives outright, and the `new:` prefix
// keeps it clear of the `row:` ids a reload produces.
//
// Seeded from the clock rather than 0 so a Fast Refresh can't mint an id that
// is already on screen — re-evaluating this module resets the counter while
// React keeps the message list's state, and from 0 the next optimistic message
// would collide with the `new:1` still rendered. Dev-only, but free to rule out.
let optimisticMessages = Date.now();

const nextUid = (): string => `new:${++optimisticMessages}`;

const STREAM_RENDER_INTERVAL_MS = 50;

// Sends the user's turn to the model. Normally `ask` continues from the cached
// prefix. A web search whose planner borrowed the chat left the planner's
// exchange as the history, so that turn is replayed over the snapshot with
// `complete` instead.
//
// Sends nothing, and resolves undefined, once `abandoned` says another conversation was opened
const streamTurn = async (
  chat: ChatEngine,
  input: string | Prompt,
  webTurn: WebSearchTurn | undefined,
  abandoned: () => boolean,
): Promise<ChatTokenStream | undefined> => {
  if (webTurn?.chatWasBorrowed) {
    await restoreChatForTurn(chat, webTurn.snapshot);
  }

  if (abandoned()) {
    return undefined;
  }

  if (!webTurn) {
    return chat.ask(input);
  }

  if (!webTurn.chatWasBorrowed) {
    return chat.ask(webTurn.prompt);
  }

  const { snapshot, prompt } = webTurn;

  return chat.complete(
    [...snapshot.history, { role: 'user', content: prompt }],
    { templateVariables: snapshot.templateVariables },
  );
};

export interface ChatThinkingOptions {
  enabled: boolean;
  open: ImplicitThinkOpen | undefined;
}

export interface ChatWebSearchOptions {
  enabled: boolean;
  chatModel: Model | undefined;
  embeddingModel: Model | undefined;
  embeddingSlot: EmbeddingSlotAccess;
}

interface UseChatGenerationOptions {
  chat: React.RefObject<ChatEngine | undefined>;
  thinking: ChatThinkingOptions;
  ingestsImage: boolean;
  ingestsAudio: boolean;
  inputText: string;
  setInputText: (text: string) => void;
  setMessages: React.Dispatch<React.SetStateAction<DisplayMessage[]>>;
  conversationId: number | undefined;
  historyPending: boolean;
  setConversationId: (id: number) => void;
  onConversationCreated: (conversationId: number) => void;
  attachments: Attachments;
  messages: DisplayMessage[];
  onTurnStart: (anchorIndex: number) => void;
  webSearch: ChatWebSearchOptions;
}

export function useChatGeneration({
  chat,
  thinking,
  ingestsImage,
  ingestsAudio,
  inputText,
  setInputText,
  conversationId,
  historyPending,
  setConversationId,
  onConversationCreated,
  attachments,
  setMessages,
  messages,
  onTurnStart,
  webSearch,
}: UseChatGenerationOptions) {
  const { t } = useTranslation();
  const [isStreaming, setIsStreaming] = useState(false);
  const stopRequestedRef = useRef(false);
  const searchAbortRef = useRef<AbortController | null>(null);

  const turnConversationRef = useRef<number | undefined>(undefined);
  const abandonedRef = useRef(false);

  // Another conversation is opening - Sending is refused
  const { conversationIdInUse } = useAppState();
  const sendBlocked = historyPending || conversationIdInUse !== conversationId;

  // Halt native generation. Reads chat.current at call time (not capture time)
  // so it stops whichever chat instance is current — it may have been recreated
  // since this hook mounted.
  const haltGeneration = useCallback(() => {
    searchAbortRef.current?.abort();
    try {
      chat.current?.stopGeneration();
    } catch (error) {
      log('ChatScreen stopGeneration failed', error);
    }
  }, [chat]);

  // Don't let a generation keep streaming into a screen that is gone. Flagged
  useEffect(() => {
    return () => {
      stopRequestedRef.current = true;
      haltGeneration();
    };
  }, [haltGeneration]);

  // Another conversation was opened (New chat, delete, a drawer pick) while a
  // turn runs, and its history is about to load into the shared chat. The
  // navigator's stopGeneration only stops a generation nobodywho has already
  // started (starting one clears the stop), so the turn must not reach the
  // model after this: it checks abandonedRef before the search and before the
  // ask, and stops a stream it finds abandoned. The search is aborted here,
  // synchronously with the switch, so the planner can't start another
  // completion after the reload lands.
  useEffect(
    () =>
      subscribeAppState(next => {
        const turnConversation = turnConversationRef.current;

        if (
          turnConversation === undefined ||
          next.conversationIdInUse === turnConversation
        ) {
          return;
        }

        abandonedRef.current = true;
        searchAbortRef.current?.abort();
      }),
    [],
  );

  const handleSend = async () => {
    const userInput = inputText.trim();
    if (!userInput || isStreaming) {
      return;
    }

    // Another conversation is opening (New chat, a drawer pick, a delete) and
    // this screen still holds the one being left: `conversationId` only moves
    // once ChatRoot has loaded the next history. A turn started now would be
    // filed under the old conversation, then run unseen on the chat that load
    // resets. Refuse it and leave the draft and attachments where they are.
    // `sendBlocked` is what the input bar shows; the store is also read live
    // for a tap that lands after it changed but before this screen re-rendered.
    if (sendBlocked || getAppState().conversationIdInUse !== conversationId) {
      return;
    }

    const activeChat = chat.current;
    if (activeChat === undefined) {
      return;
    }

    const { modelIdInUse } = getAppState();
    if (modelIdInUse === undefined) {
      return;
    }

    const { attachedDocuments } = attachments;
    const imagePath = ingestsImage ? attachedDocuments?.imagePath : undefined;
    const audioPath = ingestsAudio ? attachedDocuments?.audioPath : undefined;

    const documentsPath = [imagePath, audioPath].filter(
      (path): path is string => typeof path === 'string',
    );

    const userMessage: DisplayMessage = {
      uid: nextUid(),
      role: 'user',
      content: userInput,
      documentsPath,
    };

    const assistantUid = nextUid();
    const initialAssistantMessage: DisplayMessage = {
      uid: assistantUid,
      role: 'assistant',
      content: '',
    };

    onTurnStart(messages.length);
    setMessages(prev => [...prev, userMessage, initialAssistantMessage]);
    setInputText('');

    attachments.clearAttachmentsAfterSend(documentsPath);

    KeyboardController.dismiss();
    stopRequestedRef.current = false;
    abandonedRef.current = false;
    useWebSearchStore.getState().resetTrace();
    setIsStreaming(true);

    const dropOptimisticTurn = () =>
      setMessages(prev =>
        prev.filter(
          message =>
            message.uid !== userMessage.uid && message.uid !== assistantUid,
        ),
      );

    const isNewConversation = conversationId === undefined;
    let id: number | undefined;

    try {
      id = isNewConversation
        ? await insertConversation({ title: userInput, modelId: modelIdInUse })
        : conversationId;
    } catch (error) {
      // Outside the turn's try/finally below, so it has to settle the screen
      // itself — otherwise isStreaming stays true and blocks every later send.
      log('ChatScreen send: creating the conversation failed', error, {
        capture: true,
      });
      dropOptimisticTurn();
      setInputText(userInput);
      setIsStreaming(false);
      return;
    }

    // The model was deleted between this chat mounting and the send landing:
    // there is nothing to file the conversation under, and the chat root is
    // already routing away. Drop the two optimistic messages rather than
    // leaving them on screen above a chat that can never answer them.
    if (id === undefined) {
      log('ChatScreen send: model', modelIdInUse, 'no longer exists');
      dropOptimisticTurn();
      setIsStreaming(false);
      return;
    }

    turnConversationRef.current = id;

    if (isNewConversation) {
      useWebSearchStore.getState().transfer(NEW_CHAT_KEY, id);
      setConversationId(id);
      onConversationCreated(id);
    }

    haptics.heavy();

    const persist = async (
      message: Omit<ChatMessage, 'id' | 'timestamp' | 'conversationId'>,
    ): Promise<PersistOutcome> => {
      try {
        // No pre-check: insertMessage is a no-op when the conversation is gone,
        // which closes the window a check-then-write left open (and saves a
        // query per message).
        const insertId = await insertMessage({
          conversationId: id,
          ...message,
        });

        return insertId === undefined ? 'gone' : 'written';
      } catch (error) {
        log('ChatScreen message persistence failed', error, { capture: true });

        return 'failed';
      }
    };

    const userOutcome = await persist({
      role: 'user',
      content: userInput,
      documentsPath,
    });

    // Deleted before the turn even started: there is nothing left to answer
    // into, and the screen is already showing another chat. A `failed` write
    // still generates — the answer on screen beats no answer at all.
    if (userOutcome === 'gone') {
      turnConversationRef.current = undefined;
      setIsStreaming(false);
      return;
    }

    let startedAt = Date.now();
    let webSearchMs: number | undefined;
    let firstTokenAt: number | undefined;
    let tokenCount = 0;
    const turnToolCalls: ToolInvocation[] = [];
    let turnWebSources: WebSource[] = [];

    const thinkOpenWriter = createThinkOpenWriter(
      thinking.enabled ? thinking.open : undefined,
    );
    let accumulated = thinkOpenWriter.write('turn', '');

    // While the turn runs, the answer is published to streamedMessageStore
    // under its uid, where only its own row reads it: the screen doesn't render
    // per flush. It reaches the screen's state once, when the turn is over.
    let flushTimer: ReturnType<typeof setTimeout> | undefined;
    let lastRenderAt = 0;
    // Set once the answer has been handed to the screen's state.
    let settled = false;

    const cancelScheduledRender = () => {
      if (flushTimer !== undefined) {
        clearTimeout(flushTimer);
        flushTimer = undefined;
      }
    };

    const renderAssistant = (extra?: {
      tokensPerSecond?: number;
      timeToFirstToken?: number;
      refining?: boolean;
    }) => {
      if (settled) {
        return;
      }

      cancelScheduledRender();
      lastRenderAt = Date.now();
      const toolInvocations =
        turnToolCalls.length > 0 ? [...turnToolCalls] : undefined;
      const webSources = turnWebSources.length > 0 ? turnWebSources : undefined;

      streamedMessageStore.set(assistantUid, {
        uid: assistantUid,
        role: 'assistant',
        content: accumulated,
        ...(toolInvocations ? { toolInvocations } : {}),
        ...(webSources ? { webSources } : {}),
        ...(webSearchMs !== undefined ? { webSearchMs } : {}),
        ...extra,
      });
    };

    // Hands the answer as the row last showed it to the screen's state.
    const settleAssistant = () => {
      settled = true;
      cancelScheduledRender();

      const finished = streamedMessageStore.settle(assistantUid);

      if (finished === undefined) {
        return;
      }

      setMessages(prev => {
        const at = prev.findIndex(message => message.uid === assistantUid);

        if (at === -1) {
          return prev;
        }

        const next = [...prev];
        next[at] = finished;
        return next;
      });
    };

    // Tokens arrive far faster than anyone reads them, and each render parses
    // the whole answer again. The first token after a quiet spell shows at once
    // (time to first token stays honest); the rest are batched into one render
    // per STREAM_RENDER_INTERVAL_MS.
    const scheduleRender = () => {
      if (flushTimer !== undefined) {
        return;
      }

      const wait = lastRenderAt + STREAM_RENDER_INTERVAL_MS - Date.now();

      if (wait <= 0) {
        renderAssistant();
        return;
      }

      flushTimer = setTimeout(() => {
        flushTimer = undefined;
        renderAssistant();
      }, wait);
    };

    const unsubscribe = subscribeToolInvocations(invocation => {
      turnToolCalls.push(invocation);
      accumulated = thinkOpenWriter.write('toolResult', accumulated);
      renderAssistant();
    });

    const persistAssistant = async (metrics?: {
      tokensPerSecond?: number;
      timeToFirstToken?: number;
      webSearchMs?: number;
    }) => {
      const hasContent = hasMessageContent(accumulated);

      if (!hasContent && turnToolCalls.length === 0) {
        setMessages(prev =>
          prev.filter(message => message.uid !== assistantUid),
        );

        return;
      }

      await persist({
        role: 'assistant',
        content: hasContent ? accumulated : '',
        documentsPath: [],
        toolInvocations: turnToolCalls,
        webSources: turnWebSources,
        ...metrics,
      });
    };

    const chatReleased = () => chat.current !== activeChat;

    const persistSystemMessage = async (content: string) => {
      const outcome = await persist({
        role: 'system',
        content,
        documentsPath: [],
      });

      // Gone, or the screen shows another conversation now: the row is stored
      // under this turn's conversation but doesn't belong on screen.
      if (outcome === 'gone' || abandonedRef.current) {
        return;
      }

      setMessages(prev => [
        ...prev,
        { uid: nextUid(), role: 'system', content },
      ]);
    };

    // Cut off before a token came: takes the empty answer row off screen and,
    // unless the screen moved to another conversation, says why the stored question has no answer.
    const endWithoutAnswer = async () => {
      await persistAssistant();

      if (!abandonedRef.current) {
        await persistSystemMessage(t('screens.chat.generation.stopped'));
      }
    };

    let webTurn: WebSearchTurn | undefined;
    let acceptedAnswer: string | undefined;

    // Set once the answer is complete and kept: the digest then learns from it.
    let answered = false;
    let digest: string | null = null;

    const cannotAsk = () => chatReleased() || abandonedRef.current;
    const endBeforeAsk = async () => {
      unsubscribe();
      await endWithoutAnswer();
      turnConversationRef.current = undefined;
      setIsStreaming(false);
    };

    await settleConversationDigest();

    if (cannotAsk()) {
      await endBeforeAsk();
      return;
    }

    await applyThinking(activeChat, thinking.enabled);

    await applyToolCalling(activeChat, !webSearch.enabled);

    digest = await getConversationDigest(id).catch(error => {
      log('ChatScreen reading the conversation digest failed', error);
      return null;
    });

    // Checked again before the search or the ask can start: a switch during
    // the waits above found nothing generating to stop. The settings applied
    // meanwhile need no check of their own — every turn sets them again.
    if (cannotAsk()) {
      await endBeforeAsk();
      return;
    }

    try {
      const hasMedia = !!imagePath || !!audioPath;

      if (webSearch.enabled && hasMedia) {
        useWebSearchStore.getState().showNotice('attachment');
      }

      if (webSearch.enabled && !hasMedia && webSearch.chatModel) {
        const searchAbort = new AbortController();
        searchAbortRef.current = searchAbort;
        try {
          webTurn = await prepareWebSearchTurn({
            chat: activeChat,
            question: userInput,
            chatModel: webSearch.chatModel,
            embeddingModel: webSearch.embeddingModel,
            embeddingSlot: webSearch.embeddingSlot,
            signal: searchAbort.signal,
            ...(digest ? { digest } : {}),
          });
        } finally {
          searchAbortRef.current = null;
        }

        if (chatReleased()) {
          await endWithoutAnswer();
          return;
        }

        // Moved to another conversation mid-search: nothing to answer here.
        if (abandonedRef.current) {
          if (webTurn?.chatWasBorrowed) {
            await restoreChatForTurn(activeChat, webTurn.snapshot);
          }

          return;
        }

        if (stopRequestedRef.current) {
          if (webTurn?.chatWasBorrowed) {
            await restoreChatForTurn(activeChat, webTurn.snapshot);
            await activeChat.setChatHistory(webTurn.snapshot.history);
          }

          setMessages(prev =>
            prev.filter(message => message.uid !== assistantUid),
          );
          await persistSystemMessage(t('screens.chat.generation.stopped'));

          return;
        }

        turnWebSources = webTurn?.sources ?? [];
        webSearchMs = webTurn?.searchMs;
        startedAt = Date.now();
        renderAssistant();
      }

      const askInput =
        imagePath || audioPath
          ? new Prompt([
              Prompt.Text(userInput),
              ...(imagePath
                ? [Prompt.Image(resolveMessageDocumentPath(imagePath))]
                : []),
              ...(audioPath
                ? [Prompt.Audio(resolveMessageDocumentPath(audioPath))]
                : []),
            ])
          : userInput;

      const streamResult = await streamTurn(
        activeChat,
        askInput,
        webTurn,
        () => abandonedRef.current,
      );

      // Moved to another conversation before the turn reached the model.
      if (streamResult === undefined) {
        await endWithoutAnswer();
        return;
      }

      for await (const token of streamResult) {
        if (chat.current !== activeChat) {
          break;
        }

        // Moved to another conversation after the turn was sent.
        if (abandonedRef.current) {
          haltGeneration();
          break;
        }

        if (firstTokenAt === undefined) {
          firstTokenAt = Date.now();
        }
        tokenCount += 1;
        accumulated += token;
        scheduleRender();
      }

      const metrics = {
        ...computeGenerationMetrics(
          startedAt,
          firstTokenAt,
          streamResult.tokenCount?.() ?? tokenCount,
        ),
        ...(webSearchMs !== undefined ? { webSearchMs } : {}),
      };

      const stoppedDuringAnswer = stopRequestedRef.current || chatReleased();

      if (abandonedRef.current) {
        await persistAssistant(metrics);
        return;
      }

      const recheck =
        webTurn?.grounding &&
        !stoppedDuringAnswer &&
        Date.now() - startedAt <= ANSWER_RECHECK_TIME_BUDGET_MS
          ? planAnswerRecheck(accumulated, {
              question: userInput,
              ...webTurn.grounding,
            })
          : null;

      if (recheck) {
        log('ChatScreen re-checking the answer:', recheck.reason);

        renderAssistant({ refining: true });
        let retried = '';

        try {
          retried = await runAnswerRecheck(
            activeChat,
            recheck,
            () =>
              stopRequestedRef.current ||
              abandonedRef.current ||
              chat.current !== activeChat,
            () => abandonedRef.current,
          );
        } catch (error) {
          log('ChatScreen answer re-check failed', error);
        }

        const accepted =
          !stopRequestedRef.current &&
          !abandonedRef.current &&
          !chatReleased() &&
          recheck.accepts(retried);

        log('ChatScreen answer re-check', accepted ? 'accepted' : 'rejected');

        if (accepted) {
          accumulated = retried;
          acceptedAnswer = retried;
        }
      }

      renderAssistant(metrics);
      await persistAssistant(metrics);

      if (stoppedDuringAnswer) {
        await persistSystemMessage(t('screens.chat.generation.stopped'));
      } else {
        answered = true;
      }

      haptics.medium();
    } catch (error) {
      log('ChatScreen generation failed', error);

      renderAssistant();
      await persistAssistant(
        webSearchMs !== undefined ? { webSearchMs } : undefined,
      );

      await persistSystemMessage(
        chatReleased()
          ? t('screens.chat.generation.stopped')
          : failureMessage(error),
      );
    } finally {
      cancelScheduledRender();
      unsubscribe();
      settleAssistant();

      const abandoned = abandonedRef.current;
      turnConversationRef.current = undefined;

      if (webTurn && chat.current === activeChat && !abandoned) {
        try {
          await restoreWebSearchTurn(
            activeChat,
            webTurn.prompt,
            userInput,
            acceptedAnswer,
          );
        } catch (error) {
          log('ChatScreen restoring the plain question failed', error, {
            capture: true,
          });
        }
      }

      setIsStreaming(false);

      const answer = stripCitations(parseThinking(accumulated).rest).trim();

      if (
        answered &&
        !abandoned &&
        answer &&
        isWebSearchReady(webSearch.chatModel) &&
        chat.current === activeChat
      ) {
        const conversationIdForDigest = id;
        updateConversationDigestInBackground({
          chat: activeChat,
          previousDigest: digest,
          question: userInput,
          answer,
          onDigest: next =>
            setConversationDigest(conversationIdForDigest, next).catch(error =>
              log('ChatScreen saving the conversation digest failed', error),
            ),
        });
      }
    }
  };

  const failureMessage = (error: unknown): string => {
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

  const stopStreaming = () => {
    stopRequestedRef.current = true;
    haltGeneration();
  };

  return { isStreaming, sendBlocked, handleSend, stopStreaming };
}
