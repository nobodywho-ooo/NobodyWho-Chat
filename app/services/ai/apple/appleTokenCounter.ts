import { log } from 'helpers';

import { estimatePromptTokens } from '../../webSearch/constants/context-window';
import type { AppleMessage, NativeAppleLLM } from './nativeAppleLLM';

// How many tokens a message takes in the window the engine trims the
// conversation to. Foundation Models counts exactly from iOS 26.4 (the
// library's countTokens), but only plain text, one native call per string:
// so each message's text is counted once and cached, and every message also
// takes a few tokens of transcript formatting the count can't see. Where it
// can't count (iOS 26.0–26.3, a failed call), the text is estimated.

/** The transcript formatting around one message's text. */
export const MESSAGE_OVERHEAD_TOKENS = 4;

export type MessageSize = (message: AppleMessage) => number;

export const estimateMessageTokens: MessageSize = message =>
  estimatePromptTokens(message.content) + MESSAGE_OVERHEAD_TOKENS;

export const totalTokens = (
  messages: AppleMessage[],
  size: MessageSize = estimateMessageTokens,
): number => messages.reduce((total, message) => total + size(message), 0);

// A conversation repeats the same texts request after request; past this many
// the cache starts over rather than grow for good.
const MAX_CACHED_TEXTS = 500;

export class AppleTokenCounter {
  private readonly native: Pick<NativeAppleLLM, 'countTokens'>;
  private readonly counts = new Map<string, number>();
  private counting: boolean;

  constructor(native: Pick<NativeAppleLLM, 'countTokens'>, counting: boolean) {
    this.native = native;
    this.counting = counting;
  }

  /** Whether sizes come from the model's tokenizer, which takes a native call. */
  get countsExactly(): boolean {
    return this.counting;
  }

  // The size of each of `messages`: counts the texts not seen yet, then
  // answers from the cache (an estimate for any it couldn't count). Never
  // throws; the first failed count stops counting for good, rather than pay a
  // failing native call on every request.
  async sizer(messages: AppleMessage[]): Promise<MessageSize> {
    if (this.counting) {
      const missing = [
        ...new Set(messages.map(({ content }) => content)),
      ].filter(text => !this.counts.has(text));

      if (this.counts.size + missing.length > MAX_CACHED_TEXTS) {
        this.counts.clear();
      }

      await Promise.all(missing.map(text => this.count(text)));
    }

    return message => {
      const count = this.counts.get(message.content);

      return count === undefined
        ? estimateMessageTokens(message)
        : count + MESSAGE_OVERHEAD_TOKENS;
    };
  }

  private async count(text: string): Promise<void> {
    try {
      const count = await this.native.countTokens(text);

      if (Number.isFinite(count) && count >= 0) {
        this.counts.set(text, count);
      }
    } catch (error) {
      if (this.counting) {
        log(
          'AppleTokenCounter: countTokens failed, estimating from now on',
          error,
        );
      }

      this.counting = false;
    }
  }
}
