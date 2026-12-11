import type { Message, Prompt } from 'react-native-nobodywho';
import { log, stripThinkingBlocks } from 'helpers';

import { estimatePromptTokens } from '../../webSearch/constants/context-window';
import type { ChatToolSpec } from '../../tools';
import { toolParametersSchema } from '../../tools';
import {
  ChatCompleteOptions,
  ChatEngine,
  ChatEngineError,
  ChatEngineErrorKind,
  ChatEngineStats,
  ChatTokenStream,
} from '../chatEngine';
import { PushTokenStream } from '../pushTokenStream';
import {
  AppleTokenCounter,
  MessageSize,
  estimateMessageTokens,
  totalTokens,
} from './appleTokenCounter';
import {
  AppleMessage,
  NativeAppleLLM,
  registerAppleTool,
  unregisterAppleTool,
} from './nativeAppleLLM';

/** The system model's window on iOS 26.0–26.3, which can't report its own. */
export const APPLE_DEFAULT_CONTEXT_SIZE = 4096;

// Kept free for the answer when trimming the conversation to fit.
const ANSWER_RESERVE_TOKENS = 1024;

const REASONING_LEVEL = 'moderate';

// Text Foundation Models' native stream can emit for a snapshot with no
// content yet; @react-native-ai/apple filters it the same way.
const NULL_SNAPSHOT = 'null';

const THINK_OPEN = '<think>';
const THINK_CLOSE = '</think>';

export interface AppleChatEngineOptions {
  native: NativeAppleLLM;
  modelKey?: string;
  systemPrompt?: string;
  contextSize?: number;
  canThink: boolean;
  thinking: boolean;
  tools: ChatToolSpec[];
  countsTokens?: boolean;
  acceptsImages?: boolean;
}

type AppleStreamEntry =
  { type: 'reasoning'; id: string; text: string } | { type: string };

const contentText = (content: Message['content']): string => {
  if (typeof content === 'string') {
    return content;
  }

  if (Array.isArray(content)) {
    return content
      .map(part => (part.type === 'text' ? part.text : ''))
      .join(' ')
      .trim();
  }

  return '';
};

type ContentPart = Extract<Message['content'], unknown[]>[number];

type PromptPart = {
  tag?: unknown;
  inner?: { text?: unknown; path?: unknown };
};

const promptContent = (message: string | Prompt): Message['content'] => {
  if (typeof message === 'string') {
    return message;
  }

  const { _parts: parts, _jsonString: json } = message as unknown as {
    _parts: PromptPart[] | null;
    _jsonString: string | null;
  };

  if (!parts) {
    return json ?? '';
  }

  const content: ContentPart[] = [];

  for (const { tag, inner } of parts) {
    if (tag === 'Text' && typeof inner?.text === 'string') {
      content.push({ type: 'text', text: inner.text });
    } else if (tag === 'Image' && typeof inner?.path === 'string') {
      content.push({ type: 'image', path: inner.path });
    }
  }

  return content.some(part => part.type === 'image')
    ? content
    : contentText(content);
};

const imagePaths = (content: Message['content']): string[] =>
  Array.isArray(content)
    ? content.flatMap(part => (part.type === 'image' ? [part.path] : []))
    : [];

export const PAST_IMAGE_NOTE = '[An image was attached to this message.]';

const ERROR_KINDS: Record<string, ChatEngineErrorKind> = {
  GUARDRAIL_VIOLATION: 'refused',
  REFUSAL: 'refused',
  CONTEXT_WINDOW_EXCEEDED: 'contextExceeded',
  RATE_LIMITED: 'rateLimited',
  CONCURRENT_REQUESTS: 'rateLimited',
  MODEL_UNAVAILABLE: 'unavailable',
  ASSETS_UNAVAILABLE: 'unavailable',
  UNSUPPORTED_LANGUAGE: 'unavailable',
  UNSUPPORTED_OS: 'unavailable',
};

const toEngineError = (code: string | undefined, message: string) => {
  const kind = code ? ERROR_KINDS[code] : undefined;

  return kind
    ? new ChatEngineError(kind, message)
    : Object.assign(new Error(message), { code });
};

// The transcript the module rebuilds natively takes plain system / user /
// assistant text. Tool exchanges kept in history (helpers/chatHistory.ts
// expands them for nobodywho) are dropped: Foundation Models reruns tools
// itself, and a tool output whose call it didn't make fails the request.
//
// Images (iOS 27, attachImages) go only with the last message, the one being
// answered: the module rejects attachments anywhere else. An earlier message
// keeps a note in their place, so the model knows what its answer was about.
export const toAppleMessages = (
  systemPrompt: string | undefined,
  history: Message[],
  attachImages = false,
): AppleMessage[] => {
  const messages: AppleMessage[] = [];

  if (systemPrompt) {
    messages.push({ role: 'system', content: systemPrompt });
  }

  history.forEach((message, index) => {
    if (message.role === 'tool') {
      return;
    }

    const text = contentText(message.content);

    if (message.role === 'assistant') {
      const content = stripThinkingBlocks(text);

      if (content.length > 0) {
        messages.push({ role: 'assistant', content });
      }

      return;
    }

    const images = message.role === 'user' ? imagePaths(message.content) : [];

    if (images.length > 0 && attachImages && index === history.length - 1) {
      messages.push({
        role: 'user',
        content: text,
        attachments: images.map(path => ({ type: 'image', url: path })),
      });

      return;
    }

    const content =
      images.length > 0
        ? [text, PAST_IMAGE_NOTE].filter(Boolean).join('\n\n')
        : text;

    if (content.length > 0) {
      messages.push({ role: message.role, content });
    }
  });

  return messages;
};

// Drops the oldest turns until the conversation leaves room for the answer.
// The system prompt and the message being answered always stay.
export const trimToFit = (
  messages: AppleMessage[],
  budgetTokens: number,
  size: MessageSize = estimateMessageTokens,
): AppleMessage[] => {
  const head = messages[0]?.role === 'system' ? [messages[0]] : [];
  const body = messages.slice(head.length);

  while (
    body.length > 1 &&
    totalTokens([...head, ...body], size) > budgetTokens
  ) {
    body.shift();
  }

  // A transcript starting on an orphan answer reads oddly to the model.
  while (body.length > 1 && body[0]!.role === 'assistant') {
    body.shift();
  }

  return [...head, ...body];
};

let streamCounter = 0;

export class AppleChatEngine implements ChatEngine {
  private readonly native: NativeAppleLLM;
  private readonly modelKey: string | undefined;
  private readonly contextSize: number;
  private readonly canThink: boolean;
  private readonly acceptsImages: boolean;
  private readonly tools: ChatToolSpec[];
  private toolsEnabled = true;
  private history: Message[] = [];
  private systemPrompt: string | undefined;
  private templateVariables: Record<string, boolean>;
  private cancelActive: (() => void) | undefined;
  private destroyed = false;
  private readonly tokenCounter: AppleTokenCounter;

  // tool definitions and transcript formatting, which the engine can't count.
  private uncountedInputTokens = 0;

  constructor(opts: AppleChatEngineOptions) {
    this.native = opts.native;
    this.modelKey = opts.modelKey;
    this.contextSize = opts.contextSize ?? APPLE_DEFAULT_CONTEXT_SIZE;
    this.canThink = opts.canThink;
    this.acceptsImages = opts.acceptsImages ?? false;
    this.tools = opts.tools;
    this.systemPrompt = opts.systemPrompt;
    this.templateVariables = { enable_thinking: opts.thinking };
    this.tokenCounter = new AppleTokenCounter(
      opts.native,
      opts.countsTokens ?? false,
    );
  }

  async ask(message: string | Prompt): Promise<ChatTokenStream> {
    const turn: Message[] = [
      ...this.history,
      { role: 'user', content: promptContent(message) },
    ];

    return this.generate(turn);
  }

  async complete(
    messages: Message[],
    options: ChatCompleteOptions = {},
  ): Promise<ChatTokenStream> {
    if (options.templateVariables) {
      this.templateVariables = { ...options.templateVariables };
    }

    const [first, ...rest] = messages;
    let turn = messages;

    if (first?.role === 'system') {
      this.systemPrompt = contentText(first.content);
      turn = rest;
    }

    return this.generate(turn);
  }

  stopGeneration(): void {
    const cancel = this.cancelActive;
    this.cancelActive = undefined;
    cancel?.();
  }

  async getChatHistory(): Promise<Message[]> {
    return [...this.history];
  }

  async setChatHistory(messages: Message[]): Promise<void> {
    this.history = [...messages];
  }

  async getSystemPrompt(): Promise<string | undefined> {
    return this.systemPrompt;
  }

  async setSystemPrompt(systemPrompt: string | undefined): Promise<void> {
    this.systemPrompt = systemPrompt;
  }

  async getTemplateVariables(): Promise<Record<string, boolean>> {
    return { ...this.templateVariables };
  }

  async setTemplateVariable(name: string, value: boolean): Promise<void> {
    this.templateVariables = { ...this.templateVariables, [name]: value };
  }

  async setToolsEnabled(enabled: boolean): Promise<void> {
    this.toolsEnabled = enabled;
  }

  // What the next request would take: the history is trimmed to fit before
  // each request, so counting all of it would report a long conversation as
  // overflowing the window (and starve the web search of room) when it doesn't.
  async getStats(): Promise<ChatEngineStats> {
    const messages = toAppleMessages(this.systemPrompt, this.history);
    const size = await this.tokenCounter.sizer(messages);

    return {
      contextSize: this.contextSize,
      contextUsed:
        totalTokens(trimToFit(messages, this.requestBudget(), size), size) +
        this.uncountedInputTokens,
    };
  }

  // How many tokens the chat messages may use in the next request
  private requestBudget(): number {
    return Math.max(
      256,
      this.contextSize - ANSWER_RESERVE_TOKENS - this.uncountedInputTokens,
    );
  }

  destroy(): void {
    this.destroyed = true;
    this.stopGeneration();
    this.history = [];
  }

  // Answers the last (user) message of `turn`. The history becomes `turn` plus
  // the answer — also a partial one when stopped, as nobodywho keeps it — and
  // is left untouched when the request fails.
  private generate(turn: Message[]): ChatTokenStream {
    this.stopGeneration();

    const stream = new PushTokenStream();

    if (this.destroyed) {
      stream.fail(new Error('AppleChatEngine: used after destroy'));
      return stream;
    }

    const all = toAppleMessages(this.systemPrompt, turn, this.acceptsImages);

    if (all[all.length - 1]?.role !== 'user') {
      stream.fail(
        new Error('AppleChatEngine: the last message must be a user turn'),
      );
      return stream;
    }

    if (!this.tokenCounter.countsExactly) {
      this.run(
        trimToFit(all, this.requestBudget()),
        stream,
        turn,
        true,
        estimateMessageTokens,
      );
      return stream;
    }

    // Counting asks the native tokenizer first. Until the request starts, a
    // stop (or a newer turn, or destroy) only has to end the stream.
    const cancelPending = () => stream.end();
    this.cancelActive = cancelPending;

    this.tokenCounter.sizer(all).then(size => {
      if (this.cancelActive !== cancelPending || stream.isDone) {
        return;
      }

      this.run(
        trimToFit(all, this.requestBudget(), size),
        stream,
        turn,
        true,
        size,
      );
    });

    return stream;
  }

  private run(
    messages: AppleMessage[],
    stream: PushTokenStream,
    turn: Message[],
    mayRetry: boolean,
    size: MessageSize,
  ): void {
    const streamId = `reffen-apple-${++streamCounter}`;
    const tools = this.toolsEnabled ? this.tools : [];
    const reasoning = this.canThink && this.templateVariables.enable_thinking;

    let answer = '';
    let thinkingOpen = false;
    let emittedAny = false;
    let generatedText = '';

    const reasoningSoFar = new Map<string, string>();
    const toolIds = tools.map(spec => `${streamId}:${spec.name}`);

    const emit = (token: string) => {
      if (token.length > 0) {
        emittedAny = true;
        stream.push(token);
      }
    };

    const emitGenerated = (text: string) => {
      generatedText += text;
      emit(text);
    };

    const countTokens = (usage?: unknown) => {
      const outputTokens = (usage as { outputTokens?: unknown } | undefined)
        ?.outputTokens;
      stream.setTokenCount(
        typeof outputTokens === 'number' && outputTokens > 0
          ? outputTokens
          : estimatePromptTokens(generatedText),
      );
    };

    // The OS counts the whole request (iOS 26.4+): what it took beyond the
    // messages' own sizes, the next request must leave room for too.
    const learnUncountedInputTokens = (usage?: unknown) => {
      const inputTokens = (usage as { inputTokens?: unknown } | undefined)
        ?.inputTokens;

      if (typeof inputTokens === 'number' && inputTokens > 0) {
        this.uncountedInputTokens = Math.max(
          0,
          inputTokens - totalTokens(messages, size),
        );
      }
    };

    const closeThinking = () => {
      if (thinkingOpen) {
        thinkingOpen = false;
        emit(THINK_CLOSE);
      }
    };

    const subscriptions: { remove: () => void }[] = [];

    const cleanup = () => {
      subscriptions.forEach(subscription => subscription.remove());
      subscriptions.length = 0;
      toolIds.forEach(unregisterAppleTool);

      if (this.cancelActive === cancel) {
        this.cancelActive = undefined;
      }
    };

    const commit = () => {
      if (!this.destroyed) {
        this.history = [...turn, { role: 'assistant', content: answer }];
      }
    };

    const cancel = () => {
      try {
        this.native.cancelStream(streamId);
      } catch (error) {
        log('AppleChatEngine cancelStream failed', error);
      }

      cleanup();
      closeThinking();

      if (answer.length > 0) {
        commit();
      }

      countTokens();
      stream.end();
    };

    tools.forEach((spec, index) =>
      registerAppleTool(toolIds[index]!, async (argumentsJson: string) => {
        let args: Record<string, unknown> = {};

        try {
          const parsed = JSON.parse(argumentsJson);

          if (parsed && typeof parsed === 'object') {
            args = parsed as Record<string, unknown>;
          }
        } catch {
          log('AppleChatEngine: unreadable tool arguments', spec.name);
        }
        return spec.call(
          ...spec.parameters.map(parameter => args[parameter.name]),
        );
      }),
    );

    subscriptions.push(
      this.native.onStreamUpdate(event => {
        if (event.streamId !== streamId || stream.isDone) {
          return;
        }

        // Reasoning (iOS 27) arrives as entries whose text grows in place.
        for (const entry of (event.entries ?? []) as AppleStreamEntry[]) {
          if (entry.type !== 'reasoning' || !('text' in entry)) {
            continue;
          }

          const previous = reasoningSoFar.get(entry.id) ?? '';

          if (entry.text.length > previous.length) {
            if (!thinkingOpen) {
              thinkingOpen = true;
              emit(THINK_OPEN);
            }

            emitGenerated(
              entry.text.startsWith(previous)
                ? entry.text.slice(previous.length)
                : entry.text,
            );
            reasoningSoFar.set(entry.id, entry.text);
          }
        }

        // `content` is the answer so far, not a delta. Converts AFM' snapshots into deltas.
        const content = String(event.content ?? '');

        if (content === NULL_SNAPSHOT || answer.startsWith(content)) {
          return;
        }

        const delta = content.startsWith(answer)
          ? content.slice(answer.length)
          : content;
        answer = content;

        if (delta !== NULL_SNAPSHOT) {
          closeThinking();
          emitGenerated(delta);
        }
      }),
      this.native.onStreamComplete(event => {
        if (event.streamId !== streamId || stream.isDone) {
          return;
        }

        cleanup();
        closeThinking();
        commit();
        countTokens(event.usage);
        learnUncountedInputTokens(event.usage);
        stream.end();
      }),
      this.native.onStreamError(event => {
        if (event.streamId !== streamId || stream.isDone) {
          return;
        }

        cleanup();

        if (
          event.code === 'CONTEXT_WINDOW_EXCEEDED' &&
          mayRetry &&
          !emittedAny
        ) {
          log('AppleChatEngine: context exceeded, retrying with less history');
          this.run(trimToFit(messages, 0, size), stream, turn, false, size);

          return;
        }

        closeThinking();
        stream.fail(toEngineError(event.code, event.error));
      }),
    );

    this.cancelActive = cancel;

    try {
      this.native.generateStream(streamId, messages, {
        tools:
          tools.length > 0
            ? tools.map((spec, index) => ({
                id: toolIds[index],
                name: spec.name,
                description: spec.description,
                inputSchema: toolParametersSchema(spec),
              }))
            : undefined,
        providerOptions:
          this.modelKey || reasoning
            ? {
                ...(this.modelKey ? { model: this.modelKey } : {}),
                ...(reasoning ? { reasoningLevel: REASONING_LEVEL } : {}),
              }
            : undefined,
      });
    } catch (error) {
      cleanup();
      stream.fail(error);
    }
  }
}
