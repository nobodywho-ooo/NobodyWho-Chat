import type { Message, Prompt } from 'react-native-nobodywho';

import type {
  ChatEngine,
  ChatEngineStats,
  ChatTokenStream,
} from '../ai/chatEngine';

// Pace of the canned reply, so a send in demo mode still looks like a stream.
const TOKEN_INTERVAL_MS = 35;
const DEMO_CONTEXT_SIZE = 8000;

const delay = (ms: number) =>
  new Promise<void>(resolve => setTimeout(resolve, ms));

// A multimodal Prompt keeps its parts opaque; the demo history doesn't need them.
const promptText = (message: string | Prompt): string =>
  typeof message === 'string' ? message : '';

const demoStream = (
  text: string,
  isStopped: () => boolean,
  onDone: (emitted: string) => void,
): ChatTokenStream => {
  const tokens = text.match(/\s*\S+/g) ?? [];
  let started = false;
  let resolveFinished: (emitted: string) => void = () => undefined;
  const finished = new Promise<string>(resolve => {
    resolveFinished = resolve;
  });

  return {
    async *[Symbol.asyncIterator]() {
      started = true;
      let emitted = '';

      for (const token of tokens) {
        if (isStopped()) {
          break;
        }
        await delay(TOKEN_INTERVAL_MS);
        emitted += token;
        yield token;
      }

      onDone(emitted);
      resolveFinished(emitted);
    },
    completed: () => {
      if (started) {
        return finished;
      }
      onDone(text);
      return Promise.resolve(text);
    },
    tokenCount: () => tokens.length,
  };
};

/**
 * Stands in for a loaded model in demo mode (store screenshots): nothing is
 * read from disk, the history is only kept in memory, and every turn answers
 * with the same canned reply from the demo fixtures.
 */
export class DemoChatEngine implements ChatEngine {
  private history: Message[] = [];
  private systemPrompt: string | undefined;
  private templateVariables: Record<string, boolean> = {};
  private stopped = false;

  constructor(private readonly reply: () => string) {}

  async ask(message: string | Prompt): Promise<ChatTokenStream> {
    this.stopped = false;
    this.history.push({ role: 'user', content: promptText(message) });

    return demoStream(
      this.reply(),
      () => this.stopped,
      emitted => {
        this.history.push({
          role: 'assistant',
          content: emitted,
          toolCalls: [],
        });
      },
    );
  }

  async complete(): Promise<ChatTokenStream> {
    this.stopped = false;
    return demoStream(
      this.reply(),
      () => this.stopped,
      () => undefined,
    );
  }

  stopGeneration(): void {
    this.stopped = true;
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
    this.templateVariables[name] = value;
  }

  async setToolsEnabled(): Promise<void> {}

  async getStats(): Promise<ChatEngineStats> {
    const used = this.history.reduce(
      (total, message) =>
        total +
        Math.ceil(
          (typeof message.content === 'string' ? message.content.length : 0) /
            4,
        ),
      0,
    );
    return { contextSize: DEMO_CONTEXT_SIZE, contextUsed: used };
  }

  destroy(): void {
    this.stopped = true;
    this.history = [];
  }
}
