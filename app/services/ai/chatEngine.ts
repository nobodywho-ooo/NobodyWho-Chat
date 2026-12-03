import type { Message, Options, Prompt } from 'react-native-nobodywho';

// The chat backend as the app sees it. Deliberately the subset of nobodywho's
// `Chat` the app calls, with the same names and shapes, so:
//  - a nobodywho `Chat` *is* a ChatEngine (no wrapper; CHAT_ENGINE returns it
//    as-is and the compiler checks it still fits);
//  - other runtimes (Apple Foundation Models today, Gemini Nano maybe later)
//    plug in as adapters that mimic it;
//  - when nobodywho grows a backend for one of those, its adapter is deleted
//    and CHAT_ENGINE hands back a nobodywho `Chat` again — no call site moves.
// Message and Prompt stay nobodywho's types for the same reason: they are the
// history format the database round-trips through (helpers/chatHistory.ts).

/** A streamed answer: iterate it for tokens, or await the whole text. */
export interface ChatTokenStream extends AsyncIterable<string> {
  completed(): Promise<string>;
  tokenCount?(): number | undefined;
}

export interface ChatEngineStats {
  contextSize: number;
  contextUsed: number;
}

/** What a `complete` turn may override; the rest of the chat stays as it is. */
export type ChatCompleteOptions = Pick<Options, 'templateVariables'>;

export interface ChatEngine {
  ask(message: string | Prompt): ChatTokenStream;
  complete(messages: Message[], options?: ChatCompleteOptions): ChatTokenStream;
  stopGeneration(): void;
  getChatHistory(): Promise<Message[]>;
  setChatHistory(messages: Message[]): Promise<void>;
  getSystemPrompt(): Promise<string | undefined>;
  setSystemPrompt(systemPrompt: string | undefined): Promise<void>;
  getTemplateVariables(): Promise<Record<string, boolean>>;
  setTemplateVariable(name: string, value: boolean): Promise<void>;
  getStats(): Promise<ChatEngineStats>;
  destroy(): void;
}

// Failures a runtime reports in its own terms, sorted into the few the app
// answers differently. nobodywho never raises these; adapters do.
export type ChatEngineErrorKind =
  /** The model declined, or a safety filter stopped the answer. */
  | 'refused'
  /** The conversation no longer fits, even trimmed. */
  | 'contextExceeded'
  /** The OS is throttling requests; worth retrying later. */
  | 'rateLimited'
  /** The model can't run right now (switched off, still downloading, …). */
  | 'unavailable';

export class ChatEngineError extends Error {
  readonly kind: ChatEngineErrorKind;

  constructor(kind: ChatEngineErrorKind, message: string) {
    super(message);
    this.name = 'ChatEngineError';
    this.kind = kind;
  }
}

export const chatEngineErrorKind = (
  error: unknown,
): ChatEngineErrorKind | undefined =>
  error instanceof ChatEngineError ? error.kind : undefined;
