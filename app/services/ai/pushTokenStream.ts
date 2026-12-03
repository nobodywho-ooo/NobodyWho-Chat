import type { ChatTokenStream } from './chatEngine';

// A ChatTokenStream fed from callbacks (native events) rather than pulled from
// a native iterator, for runtimes that push their answer. One consumer may
// iterate it; `completed()` can be awaited alongside or instead, and sees every
// token whether or not anything iterated.
export class PushTokenStream implements ChatTokenStream {
  private readonly queue: string[] = [];
  private text = '';
  private finished = false;
  private failure: { error: unknown } | undefined;
  private generatedTokens: number | undefined;
  private wake: (() => void) | undefined;
  private readonly settled: Promise<string>;
  private resolveSettled!: (text: string) => void;
  private rejectSettled!: (error: unknown) => void;

  constructor() {
    this.settled = new Promise<string>((resolve, reject) => {
      this.resolveSettled = resolve;
      this.rejectSettled = reject;
    });
    // A caller that only iterates never reads `settled`; don't let its
    // rejection surface as unhandled.
    this.settled.catch(() => undefined);
  }

  get isDone(): boolean {
    return this.finished || this.failure !== undefined;
  }

  push(token: string): void {
    if (this.isDone || token.length === 0) {
      return;
    }
    this.queue.push(token);
    this.text += token;
    this.notify();
  }

  end(): void {
    if (this.isDone) {
      return;
    }
    this.finished = true;
    this.resolveSettled(this.text);
    this.notify();
  }

  fail(error: unknown): void {
    if (this.isDone) {
      return;
    }
    this.failure = { error };
    this.rejectSettled(error);
    this.notify();
  }

  completed(): Promise<string> {
    return this.settled;
  }

  setTokenCount(count: number): void {
    this.generatedTokens = count;
  }

  tokenCount(): number | undefined {
    return this.generatedTokens;
  }

  async *[Symbol.asyncIterator](): AsyncIterableIterator<string> {
    while (true) {
      const token = this.queue.shift();

      if (token !== undefined) {
        yield token;
        continue;
      }

      if (this.failure) {
        throw this.failure.error;
      }

      if (this.finished) {
        return;
      }

      await new Promise<void>(resolve => {
        this.wake = resolve;
      });
    }
  }

  private notify(): void {
    const wake = this.wake;
    this.wake = undefined;
    wake?.();
  }
}
