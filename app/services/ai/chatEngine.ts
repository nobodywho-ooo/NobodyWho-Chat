import type { Message, Options, Prompt } from 'react-native-nobodywho';

// The chat backend as the app sees it. Deliberately the subset of nobodywho's
// `Chat` the app calls, with the same names and shapes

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

// `ask` and `complete` resolve with the answer's stream once the turn has
// started: nobodywho prefills the prompt first and rejects if that fails. A
// failure can still surface from the stream itself, so callers handle both.
export interface ChatEngine {
  ask(message: string | Prompt): Promise<ChatTokenStream>;
  complete(
    messages: Message[],
    options?: ChatCompleteOptions,
  ): Promise<ChatTokenStream>;
  stopGeneration(): void;
  getChatHistory(): Promise<Message[]>;
  setChatHistory(messages: Message[]): Promise<void>;
  getSystemPrompt(): Promise<string | undefined>;
  setSystemPrompt(systemPrompt: string | undefined): Promise<void>;
  getTemplateVariables(): Promise<Record<string, boolean>>;
  setTemplateVariable(name: string, value: boolean): Promise<void>;
  setToolsEnabled(enabled: boolean): Promise<void>;
  getStats(): Promise<ChatEngineStats>;
  destroy(): void;
}

// Failures a runtime
export type ChatEngineErrorKind =
  /** The model declined, or a safety filter stopped the answer. */
  | 'refused'
  /** The conversation no longer fits, even trimmed. */
  | 'contextExceeded'
  /** The prompt doesn't fit the context size picked in the settings. */
  | 'contextTooSmall'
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

const NOBODYWHO_CONTEXT_CODES = [
  'nobodywho::input_exceeds_context',
  'nobodywho::context_shift_too_few_messages',
  'nobodywho::context_too_small_for_response',
];

export const chatEngineErrorKind = (
  error: unknown,
): ChatEngineErrorKind | undefined => {
  if (error instanceof ChatEngineError) {
    return error.kind;
  }

  if (
    error instanceof Error &&
    NOBODYWHO_CONTEXT_CODES.some(code => error.message.includes(code))
  ) {
    return 'contextTooSmall';
  }

  return undefined;
};
