import type { Message, Prompt } from 'react-native-nobodywho';
import type { ChatToolSpec } from '../../tools';
import { estimatePromptTokens } from '../../webSearch/constants/context-window';
import {
  APPLE_DEFAULT_CONTEXT_SIZE,
  AppleChatEngine,
  PAST_IMAGE_NOTE,
  toAppleMessages,
  trimToFit,
} from '../apple/AppleChatEngine';
import type { NativeAppleLLM } from '../apple/nativeAppleLLM';
import { ChatEngineError } from '../chatEngine';

type Listener<T> = (event: T) => void;

interface UpdateEvent {
  streamId: string;
  content: string;
  entries?: object[];
}

// A stand-in for the TurboModule: records each generateStream call and lets a
// test play the native events back for it.
const createNative = () => {
  const updates: Listener<UpdateEvent>[] = [];
  const completes: Listener<{ streamId: string; usage?: object }>[] = [];
  const errors: Listener<{ streamId: string; code?: string; error: string }>[] =
    [];

  const subscribe =
    <T>(listeners: Listener<T>[]) =>
    (listener: Listener<T>) => {
      listeners.push(listener);
      return {
        remove: () => listeners.splice(listeners.indexOf(listener), 1),
      };
    };

  const native = {
    generateStream: jest.fn(),
    cancelStream: jest.fn(),
    // One token per word: easy to reason about in the trimming tests.
    countTokens: jest.fn(async (text: string) => text.split(/\s+/).length),
    onStreamUpdate: subscribe(updates),
    onStreamComplete: subscribe(completes),
    onStreamError: subscribe(errors),
  };

  const lastCall = () => {
    const calls = native.generateStream.mock.calls;
    const [streamId, messages, options] = calls[calls.length - 1];
    return { streamId, messages, options };
  };

  return {
    native,
    asNative: native as unknown as NativeAppleLLM,
    lastCall,
    listenerCount: () => updates.length + completes.length + errors.length,
    update: (content: string, entries?: object[]) =>
      [...updates].forEach(l =>
        l({ streamId: lastCall().streamId, content, entries }),
      ),
    complete: (usage?: object) =>
      [...completes].forEach(l => l({ streamId: lastCall().streamId, usage })),
    fail: (code: string, error = 'native failure') =>
      [...errors].forEach(l =>
        l({ streamId: lastCall().streamId, code, error }),
      ),
  };
};

const createEngine = (
  native: NativeAppleLLM,
  overrides: Partial<ConstructorParameters<typeof AppleChatEngine>[0]> = {},
) =>
  new AppleChatEngine({
    native,
    systemPrompt: 'Be brief.',
    canThink: false,
    thinking: false,
    tools: [],
    ...overrides,
  });

const collect = async (stream: AsyncIterable<string>) => {
  const tokens: string[] = [];
  for await (const token of stream) {
    tokens.push(token);
  }
  return tokens;
};

test('streams deltas of the cumulative snapshots and records the turn', async () => {
  const fake = createNative();
  const engine = createEngine(fake.asNative);

  const stream = await engine.ask('Hi');
  fake.update('Hel');
  fake.update('Hello');
  fake.update('Hello there');
  fake.complete();

  expect(await collect(stream)).toEqual(['Hel', 'lo', ' there']);
  expect(await stream.completed()).toBe('Hello there');
  expect(fake.lastCall().messages).toEqual([
    { role: 'system', content: 'Be brief.' },
    { role: 'user', content: 'Hi' },
  ]);
  expect(await engine.getChatHistory()).toEqual([
    { role: 'user', content: 'Hi' },
    { role: 'assistant', content: 'Hello there' },
  ]);
  expect(fake.listenerCount()).toBe(0);
});

test('sends the earlier turns as the transcript, without tool exchanges', async () => {
  const fake = createNative();
  const engine = createEngine(fake.asNative);
  await engine.setChatHistory([
    { role: 'user', content: 'Weather in Paris?' },
    {
      role: 'assistant',
      content: '',
      toolCalls: [{ name: 'get_weather', arguments: { city: 'Paris' } }],
    } as never,
    { role: 'tool', name: 'get_weather', content: '12°C' },
    { role: 'assistant', content: 'It is 12°C.' },
  ]);

  engine.ask('And tomorrow?');

  expect(fake.lastCall().messages).toEqual([
    { role: 'system', content: 'Be brief.' },
    { role: 'user', content: 'Weather in Paris?' },
    { role: 'assistant', content: 'It is 12°C.' },
    { role: 'user', content: 'And tomorrow?' },
  ]);
});

test('complete takes a leading system message and template variables, which stay set', async () => {
  const fake = createNative();
  const engine = createEngine(fake.asNative);

  const stream = await engine.complete(
    [
      { role: 'system', content: 'Plan the search.' },
      { role: 'user', content: 'Find X' },
    ],
    { templateVariables: { enable_thinking: false, other: true } },
  );
  fake.update('query');
  fake.complete();
  await stream.completed();

  expect(fake.lastCall().messages[0]).toEqual({
    role: 'system',
    content: 'Plan the search.',
  });
  expect(await engine.getSystemPrompt()).toBe('Plan the search.');
  expect(await engine.getTemplateVariables()).toEqual({
    enable_thinking: false,
    other: true,
  });
  expect(await engine.getChatHistory()).toEqual([
    { role: 'user', content: 'Find X' },
    { role: 'assistant', content: 'query' },
  ]);
});

test('stopGeneration cancels natively, ends the stream and keeps the partial answer', async () => {
  const fake = createNative();
  const engine = createEngine(fake.asNative);

  const stream = await engine.ask('Tell me a story');
  fake.update('Once upon');
  engine.stopGeneration();
  // A late snapshot after the cancel is ignored.
  fake.update('Once upon a time');

  expect(await collect(stream)).toEqual(['Once upon']);
  expect(fake.native.cancelStream).toHaveBeenCalledWith(
    fake.lastCall().streamId,
  );
  expect(await engine.getChatHistory()).toEqual([
    { role: 'user', content: 'Tell me a story' },
    { role: 'assistant', content: 'Once upon' },
  ]);
});

test('a guardrail violation fails the stream as refused and leaves history alone', async () => {
  const fake = createNative();
  const engine = createEngine(fake.asNative);

  const stream = await engine.ask('Something unsafe');
  fake.fail('GUARDRAIL_VIOLATION');

  const failure = await collect(stream).catch(error => error);
  expect(failure).toBeInstanceOf(ChatEngineError);
  expect(failure.kind).toBe('refused');
  expect(await engine.getChatHistory()).toEqual([]);
});

test('an unknown native error keeps its code', async () => {
  const fake = createNative();
  const engine = createEngine(fake.asNative);

  const stream = await engine.ask('Hi');
  fake.fail('DECODING_FAILURE', 'bad output');

  const failure = await stream.completed().catch(error => error);
  expect(failure).not.toBeInstanceOf(ChatEngineError);
  expect(failure).toMatchObject({
    message: 'bad output',
    code: 'DECODING_FAILURE',
  });
});

test('an exceeded context window is retried once with only what must stay', async () => {
  const fake = createNative();
  const engine = createEngine(fake.asNative);
  await engine.setChatHistory([
    { role: 'user', content: 'Earlier question' },
    { role: 'assistant', content: 'Earlier answer' },
  ]);

  const stream = await engine.ask('Now');
  fake.fail('CONTEXT_WINDOW_EXCEEDED');

  expect(fake.native.generateStream).toHaveBeenCalledTimes(2);
  expect(fake.lastCall().messages).toEqual([
    { role: 'system', content: 'Be brief.' },
    { role: 'user', content: 'Now' },
  ]);

  fake.update('Ok');
  fake.complete();
  expect(await stream.completed()).toBe('Ok');

  // The full history is kept: only what was sent got trimmed.
  expect(await engine.getChatHistory()).toHaveLength(4);
});

test('an exceeded context window after the retry fails as contextExceeded', async () => {
  const fake = createNative();
  const engine = createEngine(fake.asNative);

  const stream = await engine.ask('Now');
  fake.fail('CONTEXT_WINDOW_EXCEEDED');
  fake.fail('CONTEXT_WINDOW_EXCEEDED');

  const failure = await stream.completed().catch(error => error);
  expect(failure.kind).toBe('contextExceeded');
});

test('tools are bridged to their spec with positional arguments, for the length of one generation', async () => {
  const fake = createNative();
  const call = jest.fn(
    async (value: number, unit: string) => `${value} ${unit}`,
  );
  const tool: ChatToolSpec = {
    name: 'convert',
    description: 'Convert a value',
    parameters: [
      { name: 'value', type: 'number' },
      { name: 'unit', type: 'string', enum: ['m', 'ft'] },
    ],
    call,
  };
  const engine = createEngine(fake.asNative, { tools: [tool] });

  const stream = await engine.ask('Convert 3 m');
  const { options } = fake.lastCall();

  expect(options.tools).toEqual([
    {
      id: expect.any(String),
      name: 'convert',
      description: 'Convert a value',
      inputSchema: {
        type: 'object',
        properties: {
          value: { type: 'number' },
          unit: { type: 'string', enum: ['m', 'ft'] },
        },
        required: ['value', 'unit'],
      },
    },
  ]);

  const registry = (
    globalThis as unknown as {
      __APPLE_LLM_TOOLS__: Record<string, (args: string) => Promise<string>>;
    }
  ).__APPLE_LLM_TOOLS__;
  const id = options.tools[0].id;

  await expect(registry[id]!('{"unit":"ft","value":3}')).resolves.toBe('3 ft');
  expect(call).toHaveBeenCalledWith(3, 'ft');

  fake.complete();
  await stream.completed();
  expect(registry[id]).toBeUndefined();
});

test('no tools are sent when the engine has none', () => {
  const fake = createNative();
  createEngine(fake.asNative).ask('Hi');

  expect(fake.lastCall().options.tools).toBeUndefined();
});

test('withheld tools are neither sent nor registered, until offered again', async () => {
  const fake = createNative();
  const tool: ChatToolSpec = {
    name: 'convert',
    description: 'Convert a value',
    parameters: [],
    call: jest.fn(async () => ''),
  };
  const engine = createEngine(fake.asNative, { tools: [tool] });

  await engine.setToolsEnabled(false);
  const withheld = await engine.ask('Hi');

  expect(fake.lastCall().options.tools).toBeUndefined();
  expect(
    Object.keys(
      (globalThis as unknown as { __APPLE_LLM_TOOLS__?: object })
        .__APPLE_LLM_TOOLS__ ?? {},
    ),
  ).toHaveLength(0);

  fake.complete();
  await withheld.completed();

  await engine.setToolsEnabled(true);
  engine.ask('Hi again');

  expect(fake.lastCall().options.tools).toHaveLength(1);
});

test('reasoning is requested and wrapped in think tags when enabled', async () => {
  const fake = createNative();
  const engine = createEngine(fake.asNative, {
    canThink: true,
    thinking: true,
  });

  const stream = await engine.ask('Why?');
  expect(fake.lastCall().options.providerOptions).toEqual({
    reasoningLevel: 'moderate',
  });

  fake.update('', [{ type: 'reasoning', id: 'r1', text: 'Let me' }]);
  fake.update('', [{ type: 'reasoning', id: 'r1', text: 'Let me think' }]);
  fake.update('Because.', [
    { type: 'reasoning', id: 'r1', text: 'Let me think' },
  ]);
  fake.complete();

  expect((await collect(stream)).join('')).toBe(
    '<think>Let me think</think>Because.',
  );
  // History keeps the answer, not the reasoning.
  expect((await engine.getChatHistory())[1]).toEqual({
    role: 'assistant',
    content: 'Because.',
  });
});

test('reasoning is not requested once enable_thinking is switched off, or where unsupported', async () => {
  const fake = createNative();
  const engine = createEngine(fake.asNative, {
    canThink: true,
    thinking: true,
  });
  await engine.setTemplateVariable('enable_thinking', false);
  engine.ask('Why?');
  expect(fake.lastCall().options.providerOptions).toBeUndefined();

  const unsupported = createNative();
  createEngine(unsupported.asNative, { canThink: false, thinking: true }).ask(
    'Why?',
  );
  expect(unsupported.lastCall().options.providerOptions).toBeUndefined();
});

test('asks the library for the model it was opened on, alongside reasoning', () => {
  const fake = createNative();
  createEngine(fake.asNative, {
    modelKey: 'system',
    canThink: true,
    thinking: true,
  }).ask('Why?');

  expect(fake.lastCall().options.providerOptions).toEqual({
    model: 'system',
    reasoningLevel: 'moderate',
  });
});

test('a new turn cancels the one still streaming', () => {
  const fake = createNative();
  const engine = createEngine(fake.asNative);

  engine.ask('First');
  const firstId = fake.lastCall().streamId;
  engine.ask('Second');

  expect(fake.native.cancelStream).toHaveBeenCalledWith(firstId);
  expect(fake.lastCall().streamId).not.toBe(firstId);
});

test('getStats reports the window and an estimate of what the conversation fills', async () => {
  const fake = createNative();
  const engine = createEngine(fake.asNative);
  await engine.setChatHistory([{ role: 'user', content: 'hello world' }]);

  const stats = await engine.getStats();
  expect(stats.contextSize).toBe(APPLE_DEFAULT_CONTEXT_SIZE);
  expect(stats.contextUsed).toBeGreaterThan(0);

  const sized = createEngine(fake.asNative, { contextSize: 8192 });
  expect((await sized.getStats()).contextSize).toBe(8192);
});

test('getStats counts only the history a request would send, not the whole conversation', async () => {
  const fake = createNative();
  const engine = createEngine(fake.asNative);
  const long = 'word '.repeat(400);
  await engine.setChatHistory(
    Array.from({ length: 20 }, (_, index): Message =>
      index % 2 === 0
        ? { role: 'user', content: long }
        : { role: 'assistant', content: long },
    ),
  );

  const { contextSize, contextUsed } = await engine.getStats();

  // Room is left for the answer, as for a real request: a long conversation
  // does not read as overflowing the window.
  expect(contextUsed).toBeLessThanOrEqual(contextSize - 1024);
  expect(contextUsed).toBeGreaterThan(0);
});

test('a reloaded answer is sent without the reasoning saved with it', async () => {
  const fake = createNative();
  const engine = createEngine(fake.asNative);
  await engine.setChatHistory([
    { role: 'user', content: 'Hi' },
    { role: 'assistant', content: '<think>The user greets me.</think>Hello!' },
  ]);

  engine.ask('How are you?');

  expect(fake.lastCall().messages).toEqual([
    { role: 'system', content: 'Be brief.' },
    { role: 'user', content: 'Hi' },
    { role: 'assistant', content: 'Hello!' },
    { role: 'user', content: 'How are you?' },
  ]);
});

test('a bogus "null" snapshot never reaches the answer', async () => {
  const fake = createNative();
  const engine = createEngine(fake.asNative);

  const stream = await engine.ask('Hi');
  fake.update('null');
  fake.update('Hi');
  fake.update('Hi there!');
  fake.complete();

  expect(await collect(stream)).toEqual(['Hi', ' there!']);
  expect(await stream.completed()).toBe('Hi there!');
  expect(await engine.getChatHistory()).toEqual([
    { role: 'user', content: 'Hi' },
    { role: 'assistant', content: 'Hi there!' },
  ]);
});

test('a snapshot that only repeats the start of the answer adds nothing', async () => {
  const fake = createNative();
  const engine = createEngine(fake.asNative);

  const stream = await engine.ask('Hi');
  fake.update('Hello there');
  fake.update('Hello');
  fake.update('Hello there, friend');
  fake.complete();

  expect(await collect(stream)).toEqual(['Hello there', ', friend']);
  expect((await engine.getChatHistory())[1]).toEqual({
    role: 'assistant',
    content: 'Hello there, friend',
  });
});

test('a destroyed engine refuses to generate', async () => {
  const fake = createNative();
  const engine = createEngine(fake.asNative);
  engine.destroy();

  await expect((await engine.ask('Hi')).completed()).rejects.toThrow('destroy');
  expect(fake.native.generateStream).not.toHaveBeenCalled();
});

describe('exact token counts (iOS 26.4+)', () => {
  const flush = () =>
    new Promise<void>(resolve => setImmediate(() => resolve()));
  const words = (count: number) => Array(count).fill('w').join(' ');

  test('trims on the tokenizer counts, once they are in', async () => {
    const fake = createNative();
    const engine = createEngine(fake.asNative, { countsTokens: true });
    await engine.setChatHistory([
      { role: 'user', content: words(2000) },
      { role: 'assistant', content: words(2000) },
      { role: 'user', content: 'short' },
      { role: 'assistant', content: 'reply' },
    ]);

    engine.ask('next');
    expect(fake.native.generateStream).not.toHaveBeenCalled();
    await flush();

    // 4096 window − 1024 for the answer: the two 2000-token turns can't stay.
    expect(fake.lastCall().messages).toEqual([
      { role: 'system', content: 'Be brief.' },
      { role: 'user', content: 'short' },
      { role: 'assistant', content: 'reply' },
      { role: 'user', content: 'next' },
    ]);
    expect(fake.native.countTokens).toHaveBeenCalledWith(words(2000));
  });

  test('a stop before the request starts ends the stream and sends nothing', async () => {
    const fake = createNative();
    const engine = createEngine(fake.asNative, { countsTokens: true });

    const stream = await engine.ask('Hi');
    engine.stopGeneration();
    await flush();

    expect(await collect(stream)).toEqual([]);
    expect(fake.native.generateStream).not.toHaveBeenCalled();
  });

  test('a newer turn supersedes one still counting', async () => {
    const fake = createNative();
    const engine = createEngine(fake.asNative, { countsTokens: true });

    const first = engine.ask('first');
    engine.ask('second');
    await flush();

    expect(await collect(await first)).toEqual([]);
    expect(fake.native.generateStream).toHaveBeenCalledTimes(1);
    expect(fake.lastCall().messages.at(-1)).toEqual({
      role: 'user',
      content: 'second',
    });
  });

  test('getStats counts with the tokenizer, plus the input tokens it could not count', async () => {
    const fake = createNative();
    const engine = createEngine(fake.asNative, { countsTokens: true });

    const stream = await engine.ask('one two three');
    await flush();
    fake.update('four five');
    // System (2) + user (3) words, 4 overhead tokens each = 13: the OS saw
    // 313, so 300 went to the request itself (instructions, tools).
    fake.complete({ inputTokens: 313, outputTokens: 2 });
    await collect(stream);

    const { contextUsed } = await engine.getStats();
    // System, user and answer (2 + 3 + 2 words, + 4 each) plus the uncounted input tokens.
    expect(contextUsed).toBe(7 + 3 * 4 + 300);
  });

  test('uncounted input tokens leave less room for the history', async () => {
    const fake = createNative();
    const engine = createEngine(fake.asNative, { countsTokens: true });

    const stream = await engine.ask('hello');
    await flush();
    fake.update('hi');
    fake.complete({ inputTokens: 2500, outputTokens: 1 });
    await collect(stream);

    // 4096 − 1024 − ~2490 uncounted tokens leaves room for under 600 tokens.
    await engine.setChatHistory([
      { role: 'user', content: words(800) },
      { role: 'assistant', content: 'ok' },
    ]);
    engine.ask('next');
    await flush();

    expect(fake.lastCall().messages).toEqual([
      { role: 'system', content: 'Be brief.' },
      { role: 'user', content: 'next' },
    ]);
  });
});

describe('token count', () => {
  test('is the native output token count when the OS reports one', async () => {
    const fake = createNative();
    const stream = await createEngine(fake.asNative).ask('Hi');
    fake.update('Hello');
    fake.update('Hello there, how are you?');
    fake.complete({ inputTokens: 12, outputTokens: 7 });

    expect(await collect(stream)).toHaveLength(2);
    expect(stream.tokenCount?.()).toBe(7);
  });

  test('is estimated from the generated text without one, not counted per snapshot', async () => {
    const fake = createNative();
    const stream = await createEngine(fake.asNative).ask('Hi');
    const answer = 'word '.repeat(40).trim();
    fake.update(answer);
    fake.complete();

    expect(await collect(stream)).toHaveLength(1);
    expect(stream.tokenCount?.()).toBe(estimatePromptTokens(answer));
  });

  test('leaves out the <think> markers the engine adds', async () => {
    const fake = createNative();
    const stream = await createEngine(fake.asNative, {
      canThink: true,
      thinking: true,
    }).ask('Hi');
    fake.update('', [{ type: 'reasoning', id: 'r1', text: 'Let me see' }]);
    fake.update('Hello');
    fake.complete();

    expect(await collect(stream)).toEqual([
      '<think>',
      'Let me see',
      '</think>',
      'Hello',
    ]);
    expect(stream.tokenCount?.()).toBe(estimatePromptTokens('Let me seeHello'));
  });

  test('is estimated when the generation is stopped', async () => {
    const fake = createNative();
    const engine = createEngine(fake.asNative);
    const stream = await engine.ask('Hi');
    fake.update('Hello there');
    engine.stopGeneration();

    expect(await collect(stream)).toEqual(['Hello there']);
    expect(stream.tokenCount?.()).toBe(estimatePromptTokens('Hello there'));
  });
});

describe('trimToFit', () => {
  const long = 'word '.repeat(200);
  const messages = toAppleMessages('System', [
    { role: 'user', content: long },
    { role: 'assistant', content: long },
    { role: 'user', content: long },
    { role: 'assistant', content: long },
    { role: 'user', content: 'last' },
  ]);

  test('keeps everything that fits', () => {
    expect(trimToFit(messages, 100_000)).toEqual(messages);
  });

  test('drops the oldest turns first, never the system prompt or the last message', () => {
    const trimmed = trimToFit(messages, 0);
    expect(trimmed).toEqual([
      { role: 'system', content: 'System' },
      { role: 'user', content: 'last' },
    ]);
  });

  test('does not start the transcript on an answer', () => {
    const trimmed = trimToFit(messages, 380);
    expect(trimmed[1]?.role).toBe('user');
  });
});

describe('image prompts (iOS 27)', () => {
  // Shaped like a nobodywho Prompt: its parts are uniffi ContentPart enums.
  const prompt = (...parts: object[]) =>
    ({ _parts: parts, _jsonString: null }) as unknown as Prompt;
  const text = (value: string) => ({ tag: 'Text', inner: { text: value } });
  const image = (path: string) => ({ tag: 'Image', inner: { path } });
  const audio = (path: string) => ({ tag: 'Audio', inner: { path } });

  test('sends the images with the prompt and keeps them in the history', async () => {
    const fake = createNative();
    const engine = createEngine(fake.asNative, { acceptsImages: true });

    const stream = await engine.ask(
      prompt(text('What is this?'), image('/docs/cat.jpg'), audio('/a.wav')),
    );
    fake.update('A cat.');
    fake.complete();
    await stream.completed();

    expect(fake.lastCall().messages).toEqual([
      { role: 'system', content: 'Be brief.' },
      {
        role: 'user',
        content: 'What is this?',
        attachments: [{ type: 'image', url: '/docs/cat.jpg' }],
      },
    ]);
    expect(await engine.getChatHistory()).toEqual([
      {
        role: 'user',
        content: [
          { type: 'text', text: 'What is this?' },
          { type: 'image', path: '/docs/cat.jpg' },
        ],
      },
      { role: 'assistant', content: 'A cat.' },
    ]);
  });

  test('sends an image with no text', () => {
    const fake = createNative();
    createEngine(fake.asNative, { acceptsImages: true }).ask(
      prompt(image('/docs/cat.jpg')),
    );

    expect(fake.lastCall().messages[1]).toEqual({
      role: 'user',
      content: '',
      attachments: [{ type: 'image', url: '/docs/cat.jpg' }],
    });
  });

  test('earlier images become a note: the module takes them on the last message only', async () => {
    const fake = createNative();
    const engine = createEngine(fake.asNative, { acceptsImages: true });
    await engine.setChatHistory([
      {
        role: 'user',
        content: [
          { type: 'text', text: 'What is this?' },
          { type: 'image', path: '/docs/cat.jpg' },
        ],
      },
      { role: 'assistant', content: 'A cat.' },
      { role: 'user', content: [{ type: 'image', path: '/docs/dog.jpg' }] },
      { role: 'assistant', content: 'A dog.' },
    ]);

    engine.ask('Which is bigger?');

    expect(fake.lastCall().messages).toEqual([
      { role: 'system', content: 'Be brief.' },
      { role: 'user', content: `What is this?\n\n${PAST_IMAGE_NOTE}` },
      { role: 'assistant', content: 'A cat.' },
      { role: 'user', content: PAST_IMAGE_NOTE },
      { role: 'assistant', content: 'A dog.' },
      { role: 'user', content: 'Which is bigger?' },
    ]);
  });

  test('a model without image input gets a note, never an attachment', () => {
    const fake = createNative();
    createEngine(fake.asNative).ask(
      prompt(text('What is this?'), image('/docs/cat.jpg')),
    );

    expect(fake.lastCall().messages[1]).toEqual({
      role: 'user',
      content: `What is this?\n\n${PAST_IMAGE_NOTE}`,
    });
  });

  test('a prompt without images stays plain text', () => {
    const fake = createNative();
    createEngine(fake.asNative, { acceptsImages: true }).ask(
      prompt(text('Hi'), audio('/a.wav')),
    );

    expect(fake.lastCall().messages[1]).toEqual({
      role: 'user',
      content: 'Hi',
    });
  });

  test('keeps the images when retrying with less history', async () => {
    const fake = createNative();
    const engine = createEngine(fake.asNative, { acceptsImages: true });
    await engine.setChatHistory([
      { role: 'user', content: 'Earlier' },
      { role: 'assistant', content: 'Answer' },
    ]);

    engine.ask(prompt(text('What is this?'), image('/docs/cat.jpg')));
    fake.fail('CONTEXT_WINDOW_EXCEEDED');

    expect(fake.native.generateStream).toHaveBeenCalledTimes(2);
    expect(fake.lastCall().messages).toEqual([
      { role: 'system', content: 'Be brief.' },
      {
        role: 'user',
        content: 'What is this?',
        attachments: [{ type: 'image', url: '/docs/cat.jpg' }],
      },
    ]);
  });
});
