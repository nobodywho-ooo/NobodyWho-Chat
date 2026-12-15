import { log as logHelper } from 'helpers';

import type { WebSearchResult } from '../types';
import type { WebSearchProvider } from '../types';
import { createEncoderEmbeddings, type WebEmbeddings } from '../embeddings';

jest.mock('../text/textSplitter', () => ({
  RecursiveCharacterTextSplitter: jest
    .fn()
    .mockImplementation(({ chunkSize }: { chunkSize: number }) => ({
      splitText: jest.fn(async (text: string) => {
        const chunks: string[] = [];
        for (let i = 0; i < text.length; i += chunkSize) {
          chunks.push(text.slice(i, i + chunkSize));
        }
        return chunks;
      }),
    })),
}));

// These cases exercise the model planner; the fast plan has its own suite.
jest.mock('../fastPlan', () => ({
  ...jest.requireActual('../fastPlan'),
  fastPlanWebSearch: () => null,
}));

jest.mock('../url/extractArticle', () => ({
  ...jest.requireActual('../url/extractArticle'),
  extractArticle: jest.fn(),
}));
jest.mock('../transientRetrieval', () => {
  const actual = jest.requireActual('../transientRetrieval');
  return {
    ...actual,
    retrieveWebPassages: jest.fn(actual.retrieveWebPassages),
  };
});

import { runWebSearch } from '../runWebSearch';
import { retrieveWebPassages } from '../transientRetrieval';
import type { WebSearchProgressEvent } from '../runWebSearch';
import { extractArticle } from '../url/extractArticle';
import { clearWebCaches } from '../cache/webCache';
import { getModelProfile, type ModelProfile } from '../modelProfile';
import { WEB_SEARCH_MAX_RESULTS } from '../constants/web';
import { sourcesPresentInContext } from '../text/contextUtils';

const axisOf = (text: string): number[] => {
  const lower = text.toLowerCase();
  const weather = /weather|wetter|temperature/.test(lower) ? 1 : 0;
  const sport = /football|match|score/.test(lower) ? 1 : 0;
  const filler = weather || sport ? 0.1 : 1;
  return [weather, sport, filler];
};
const fakeEmbeddings = {
  embedQuery: jest.fn(async (t: string) => axisOf(t)),
  embedDocument: jest.fn(async (t: string) => axisOf(t)),
  runWithLoadedModel: jest.fn(<T>(operation: () => Promise<T>) => operation()),
  release: jest.fn(),
} as unknown as WebEmbeddings;

class MockProvider implements WebSearchProvider {
  readonly id = 'mock';
  calls: string[] = [];
  constructor(
    private readonly map: Record<string, WebSearchResult[]>,
    private readonly ready = true,
  ) {}
  isReady() {
    return this.ready;
  }
  async search(query: string): Promise<WebSearchResult[]> {
    this.calls.push(query);
    return (this.map[query] ?? []).slice(0, WEB_SEARCH_MAX_RESULTS);
  }
}

const weatherPage = (url: string): WebSearchResult => ({
  title: 'Warsaw weather',
  url,
  snippet: 'Warsaw weather today',
  content:
    'Warsaw weather today: 21C, sunny, light wind, temperature high. '.repeat(
      12,
    ),
});
const sportPage = (url: string): WebSearchResult => ({
  title: 'Football',
  url,
  snippet: 'Football recap',
  content:
    'Football match score last night in the league recap report. '.repeat(12),
});

const WEATHER_TEXT =
  'Warsaw weather today: 21C, sunny, light wind, temperature high. '.repeat(12);
const SPORT_TEXT =
  'Football match score last night in the league recap report. '.repeat(12);

const PHONE_TEXT =
  'Samsung Galaxy S25 price and specifications, display, battery and camera. '.repeat(
    12,
  );

const bareResult = (url: string): WebSearchResult => ({
  title: url,
  url,
  snippet: 'snippet',
});

const noGen = async () => '';

beforeEach(() => {
  jest.clearAllMocks();
  jest.spyOn(console, 'warn').mockImplementation(() => {});
});
afterEach(() => (console.warn as jest.Mock).mockRestore());

describe('runWebSearch', () => {
  it('gates out messages the planner marks needs_search=false', async () => {
    const provider = new MockProvider({});
    const out = await runWebSearch({
      query: 'is the sky blue?',
      history: [],
      provider,
      embeddings: fakeEmbeddings,
      embeddingModelReady: true,
      generate: async () =>
        '{"needs_search": false, "intent": "general knowledge", "kind": "chat", "queries": []}',
      today: '2026-07-20',
    });
    expect(out.context).toEqual([]);
    expect(out.telemetry.skippedReason).toBe('gated');
    expect(provider.calls).toHaveLength(0);
  });

  it('gates small talk before the planner is ever asked', async () => {
    const provider = new MockProvider({});
    const generate = jest.fn(async () => '');
    const out = await runWebSearch({
      query: 'Thanks, that was helpful.',
      history: [],
      provider,
      embeddings: fakeEmbeddings,
      embeddingModelReady: true,
      generate,
      today: '2026-07-20',
    });
    expect(out.telemetry.skippedReason).toBe('gated');
    expect(generate).not.toHaveBeenCalled();
    expect(provider.calls).toHaveLength(0);
  });

  it('answers a currency conversion from the rate service without asking the planner', async () => {
    const provider = new MockProvider({});
    const generate = jest.fn(async () => '');
    const out = await runWebSearch({
      query: 'How much is 100 USD in EUR?',
      history: [],
      provider,
      embeddings: fakeEmbeddings,
      embeddingModelReady: true,
      generate,
      today: '2026-07-20',
      resolveQuote: async () => ({
        id: 'currency',
        text: '100 USD = 85.82 EUR',
        sourceUrl: 'https://frankfurter.dev',
        sourceTitle: 'Frankfurter',
        asOf: '2026-07-20',
      }),
    });
    expect(sourcesPresentInContext(out.context[0])).toContain('Frankfurter');
    expect(out.context[0]).toContain('100 USD = 85.82 EUR');
    expect(out.sourceDocuments[0].url).toBe('https://frankfurter.dev');
    expect(out.telemetry.finalLabel).toBe('correct');
    expect(generate).not.toHaveBeenCalled();
    expect(provider.calls).toHaveLength(0);
  });

  it('falls through to the search path when no quote can be resolved', async () => {
    const provider = new MockProvider({});
    const generate = jest.fn(
      async () => '{"needs_search": true, "intent": "weather", "queries": []}',
    );
    await runWebSearch({
      query: 'warsaw weather',
      history: [],
      provider,
      embeddings: fakeEmbeddings,
      embeddingModelReady: true,
      generate,
      today: '2026-07-20',
      resolveQuote: async () => undefined,
    });
    expect(generate).toHaveBeenCalled();
  });

  it('skips when the provider is not ready', async () => {
    const provider = new MockProvider({}, false);
    const out = await runWebSearch({
      query: 'warsaw weather',
      history: [],
      provider,
      embeddings: fakeEmbeddings,
      embeddingModelReady: true,
      generate: noGen,
      today: '2026-07-20',
    });
    expect(out.telemetry.skippedReason).toBe('provider-not-ready');
    expect(provider.calls).toHaveLength(0);
  });

  it('never fetches a result written in another script than the question (live-found)', async () => {
    const provider = new MockProvider({
      'warsaw weather': [
        {
          title: 'الطقس في وارسو اليوم ودرجات الحرارة',
          url: 'https://arabic.example/1',
          snippet: 'توقعات الطقس في وارسو لهذا اليوم مع درجات الحرارة',
        },
        weatherPage('https://weather.example/1'),
      ],
    });
    const out = await runWebSearch({
      query: 'warsaw weather',
      history: [],
      provider,
      embeddings: fakeEmbeddings,
      embeddingModelReady: true,
      generate: noGen,
      today: '2026-07-20',
    });
    expect(out.sourceDocuments.map(doc => doc.url)).toEqual([
      'https://weather.example/1',
    ]);
    expect(out.context.join(' ')).not.toContain('وارسو');
  });

  describe('a question with two parts', () => {
    const question =
      'Who won the 2025 Nobel Prizes in Physics and in Chemistry?';
    const searchWith = async (profile?: ModelProfile) => {
      const provider = new MockProvider({});
      await runWebSearch({
        query: question,
        history: [],
        provider,
        embeddings: fakeEmbeddings,
        embeddingModelReady: true,
        generate: noGen,
        today: '2026-07-20',
        ...(profile ? { profile } : {}),
      });
      return provider.calls;
    };

    it('searches each part on its own when the plan has a single query', async () => {
      const calls = await searchWith();
      expect(
        calls.some(call => /Physics/.test(call) && !/Chemistry/.test(call)),
      ).toBe(true);
      expect(
        calls.some(call => /Chemistry/.test(call) && !/Physics/.test(call)),
      ).toBe(true);
      expect(calls.every(call => call.includes('2025'))).toBe(true);
    });

    it('still searches the planned query next to the parts', async () => {
      const calls = await searchWith();
      expect(
        calls.some(call => /Physics/.test(call) && /Chemistry/.test(call)),
      ).toBe(true);
    });

    it('keeps one search when the profile turns splitting off', async () => {
      const calls = await searchWith({
        ...getModelProfile(null),
        webSplitQuestionParts: false,
      });
      expect(
        calls.some(call => /Physics/.test(call) && /Chemistry/.test(call)),
      ).toBe(true);
    });
  });

  describe('a question with three parts', () => {
    const question =
      'Who won the 2025 Nobel Prizes in Physics, in Chemistry and in Medicine?';
    const FIELDS = ['Physics', 'Chemistry', 'Medicine'];
    const PAGES_PER_QUERY = 2;

    class PerFieldProvider implements WebSearchProvider {
      readonly id = 'per-field';
      calls: string[] = [];
      isReady() {
        return true;
      }
      async search(query: string): Promise<WebSearchResult[]> {
        this.calls.push(query);
        const named = FIELDS.filter(field => query.includes(field));
        const host = named.length === 1 ? named[0]!.toLowerCase() : 'combined';
        return Array.from({ length: PAGES_PER_QUERY }, (_, index) => ({
          title: `2025 Nobel Prize ${named.join(' ')} ${index}`,
          url: `https://${host}.example/${index}`,
          snippet: `2025 Nobel Prize in ${named.join(' ')} winners`,
        }));
      }
    }

    const searchWith = async () => {
      const provider = new PerFieldProvider();
      const events: WebSearchProgressEvent[] = [];
      (extractArticle as jest.Mock).mockImplementation(async (url: string) => ({
        url,
        title: url,
        text: `The 2025 Nobel Prize winners announced at ${url}. `.repeat(12),
        siteName: url,
      }));
      await runWebSearch({
        query: question,
        history: [],
        provider,
        embeddings: fakeEmbeddings,
        embeddingModelReady: true,
        generate: noGen,
        onProgress: event => events.push(event),
        today: '2026-07-20',
      });
      return { calls: provider.calls, events };
    };

    it('searches each of the three parts on its own next to the planned query', async () => {
      const { calls } = await searchWith();
      for (const field of FIELDS) {
        expect(
          calls.filter(call =>
            FIELDS.every(other => call.includes(other) === (other === field)),
          ),
        ).toHaveLength(1);
      }
      expect(
        calls.filter(call => FIELDS.every(field => call.includes(field))),
      ).toHaveLength(1);
    });

    it('reads a page for every part in the first wave so the third is not left to its snippet', async () => {
      const { events } = await searchWith();
      const firstRanking = events.findIndex(event => event.type === 'ranking');
      const readFirst = events
        .slice(0, firstRanking)
        .filter(event => event.type === 'fetched')
        .map(event => event.host);
      for (const field of FIELDS) {
        expect(readFirst).toContain(`${field.toLowerCase()}.example`);
      }
    });
  });

  it('runs one round and reports it on strong retrieval', async () => {
    const provider = new MockProvider({
      'warsaw weather': [weatherPage('https://weather.example/1')],
    });
    const events: WebSearchProgressEvent[] = [];
    const out = await runWebSearch({
      query: 'warsaw weather',
      history: [],
      provider,
      embeddings: fakeEmbeddings,
      embeddingModelReady: true,
      generate: noGen,
      onProgress: e => events.push(e),
      today: '2026-07-20',
    });
    expect(out.telemetry.providerCalls).toBe(1);
    expect(out.telemetry.rounds).toHaveLength(1);
    expect(out.context.join('\n')).toContain('weather');
    expect(events.some(e => e.type === 'searching')).toBe(true);
    expect(events.some(e => e.type === 'done')).toBe(true);
    expect(events.some(e => e.type === 'weak')).toBe(false);
  });

  it('logs the plan it is about to run, kind included, so a device session can grade the planner (S8.4)', async () => {
    const log = jest.mocked(logHelper);
    const provider = new MockProvider({
      'wie ist das Wetter heute in Warschau': [
        weatherPage('https://weather.example/1'),
      ],
    });
    await runWebSearch({
      query: 'wie ist das Wetter heute in Warschau',
      history: [],
      provider,
      embeddings: fakeEmbeddings,
      embeddingModelReady: true,
      generate: async () =>
        '{"needs_search": true, "intent": "current Warsaw weather", "kind": "fact", "queries": ["warsaw weather"]}',
      today: '2026-07-20',
    });
    const logged = (label: string) => {
      const line = log.mock.calls
        .map(call => String(call[0]))
        .find(entry => entry.startsWith(`${label} `));
      return line ? JSON.parse(line.slice(label.length + 1)) : undefined;
    };
    expect(logged('Web search plan')).toMatchObject({
      needsSearch: true,
      kind: 'fact',
      queries: ['wie ist das Wetter heute in Warschau'],
    });
    expect(logged('Web search outcome')).toMatchObject({
      results: 1,
      withContent: 1,
      rounds: [{ results: 1 }],
    });
  });

  it('searches a plan query the language filter discarded, when the question finds nothing', async () => {
    const specPage: WebSearchResult = {
      title: 'Samsung QE65QN90D specs',
      url: 'https://specs.example/qn90d',
      snippet: 'Samsung QE65QN90D refresh rate 144 Hz',
      content: 'Samsung QE65QN90D refresh rate 144 Hz, 4K, Neo QLED. '.repeat(
        12,
      ),
    };
    const provider = new MockProvider({
      'Samsung QE65QN90D refresh rate': [specPage],
    });
    const out = await runWebSearch({
      query: '¿Qué frecuencia de actualización tiene el Samsung QE65QN90D?',
      history: [],
      provider,
      embeddings: fakeEmbeddings,
      embeddingModelReady: true,
      generate: async () =>
        '{"needs_search": true, "intent": "TV refresh rate", "kind": "specs", "queries": ["Samsung QE65QN90D refresh rate"]}',
      today: '2026-07-20',
    });
    expect(provider.calls).toEqual([
      '¿Qué frecuencia de actualización tiene el Samsung QE65QN90D?',
      'Samsung QE65QN90D refresh rate',
      'Samsung QE65QN90D',
    ]);
    expect(out.telemetry.plannedQueries).toContain(
      'Samsung QE65QN90D refresh rate',
    );
    expect(out.sourceDocuments.map(doc => doc.url)).toEqual([specPage.url]);
  });

  it('retries a zero-result search with the question’s anchors and the expected terms', async () => {
    const specPage: WebSearchResult = {
      title: 'Samsung QE65QN90D — technical data',
      url: 'https://shop.example/qn90d',
      snippet: 'Samsung QE65QN90D refresh rate 144 Hz',
      content: 'Samsung QE65QN90D refresh rate 144 Hz, 4K. '.repeat(12),
    };
    const provider = new MockProvider({
      'Samsung QE65QN90D refresh rate': [specPage],
    });
    const out = await runWebSearch({
      query: 'What refresh rate does the Samsung QE65QN90D have?',
      history: [],
      provider,
      embeddings: fakeEmbeddings,
      embeddingModelReady: true,
      generate: async () =>
        '{"needs_search": true, "intent": "TV refresh rate", "kind": "specs", "queries": ["What refresh rate does the Samsung QE65QN90D have?"], "expects": ["refresh rate"]}',
      today: '2026-07-20',
    });
    expect(provider.calls).toEqual([
      'What refresh rate does the Samsung QE65QN90D have?',
      'Samsung QE65QN90D refresh rate',
    ]);
    expect(out.sourceDocuments.map(doc => doc.url)).toEqual([specPage.url]);
  });

  const delay = (ms: number) =>
    new Promise<void>(resolve => setTimeout(resolve, ms));

  it('keeps searching when the planner outlives the deadline', async () => {
    const provider = new MockProvider({
      'warsaw weather': [weatherPage('https://weather.example/1')],
    });
    const events: WebSearchProgressEvent[] = [];
    const out = await runWebSearch({
      query: 'warsaw weather',
      history: [],
      provider,
      embeddings: fakeEmbeddings,
      embeddingModelReady: true,
      generate: async () => {
        await delay(40);
        return '{"needs_search": true, "intent": "weather", "kind": "fact", "queries": ["warsaw weather"]}';
      },
      searchTimeoutMs: 10,
      onProgress: event => events.push(event),
      today: '2026-07-20',
    });
    expect(out.telemetry.aborted).toBeUndefined();
    expect(events.some(event => event.type === 'timeout')).toBe(false);
    expect(out.sourceDocuments).toHaveLength(1);
  });

  it('gives up with a timeout when the search itself outlives the deadline', async () => {
    const provider = new MockProvider({
      'warsaw weather': [weatherPage('https://weather.example/1')],
    });
    const slowSearch = provider.search.bind(provider);
    provider.search = async (query: string) => {
      await delay(40);
      return slowSearch(query);
    };
    const events: WebSearchProgressEvent[] = [];
    const out = await runWebSearch({
      query: 'wie ist das Wetter in Warschau',
      history: [],
      provider,
      embeddings: fakeEmbeddings,
      embeddingModelReady: true,
      generate: async () =>
        '{"needs_search": true, "intent": "weather", "kind": "fact", "queries": ["Warsaw weather"]}',
      searchTimeoutMs: 10,
      onProgress: event => events.push(event),
      today: '2026-07-20',
    });
    expect(out.telemetry.aborted).toBe('timeout');
    expect(events.some(event => event.type === 'timeout')).toBe(true);
    expect(provider.calls).toHaveLength(1);
    expect(out.sourceDocuments).toHaveLength(0);
  });

  it('holds the deadline while the user is solving a search engine challenge', async () => {
    const provider = new MockProvider({
      'warsaw weather': [weatherPage('https://weather.example/1')],
    });
    let challenged = false;
    const searchBehindChallenge = provider.search.bind(provider);
    provider.search = async (query: string) => {
      challenged = true;
      await delay(40);
      challenged = false;
      return searchBehindChallenge(query);
    };
    const challengedProvider = Object.assign(provider, {
      isChallengeActive: () => challenged,
    });
    const events: WebSearchProgressEvent[] = [];
    const out = await runWebSearch({
      query: 'warsaw weather',
      history: [],
      provider: challengedProvider,
      embeddings: fakeEmbeddings,
      embeddingModelReady: true,
      generate: async () =>
        '{"needs_search": true, "intent": "weather", "kind": "fact", "queries": ["warsaw weather"]}',
      searchTimeoutMs: 10,
      onProgress: event => events.push(event),
      today: '2026-07-20',
    });
    expect(out.telemetry.aborted).toBeUndefined();
    expect(events.some(event => event.type === 'timeout')).toBe(false);
    expect(out.sourceDocuments).toHaveLength(1);
  });

  it('records a stop when the caller aborts after the plan', async () => {
    const controller = new AbortController();
    const provider = new MockProvider({
      'warsaw weather': [weatherPage('https://weather.example/1')],
    });
    const events: WebSearchProgressEvent[] = [];
    const out = await runWebSearch({
      query: 'warsaw weather',
      history: [],
      provider,
      embeddings: fakeEmbeddings,
      embeddingModelReady: true,
      generate: async () => {
        controller.abort();
        return '{"needs_search": true, "intent": "weather", "kind": "fact", "queries": ["warsaw weather"]}';
      },
      signal: controller.signal,
      searchTimeoutMs: 1000,
      onProgress: event => events.push(event),
      today: '2026-07-20',
    });
    expect(out.telemetry.aborted).toBe('stopped');
    expect(events.some(event => event.type === 'timeout')).toBe(false);
    expect(provider.calls).toHaveLength(0);
  });

  it('threads the planned intent into telemetry instead of dropping it', async () => {
    const provider = new MockProvider({
      'warsaw weather': [weatherPage('https://weather.example/1')],
    });
    const out = await runWebSearch({
      query: 'wie ist das Wetter heute in Warschau',
      history: [],
      provider,
      embeddings: fakeEmbeddings,
      embeddingModelReady: true,
      generate: async () =>
        '{"needs_search": true, "intent": "current Warsaw weather", "queries": ["warsaw weather"]}',
      today: '2026-07-20',
    });
    expect(out.telemetry.intent).toBe('current Warsaw weather');
  });

  it('ranks the kept results before spending the fetch budget', async () => {
    const filler = Array.from({ length: 4 }, (_, i) => ({
      title: `Gallery ${i}`,
      url: `https://gallery${i}.example/x`,
      snippet: 'photo album',
    }));
    const buried = {
      title: 'Warsaw weather',
      url: 'https://buried.example/x',
      snippet: 'Warsaw weather today temperature',
    };
    const provider = new MockProvider({
      'warsaw weather': [...filler, buried],
    });
    (extractArticle as jest.Mock).mockImplementation(async (url: string) => ({
      url,
      title: url,
      text: url.includes('buried') ? WEATHER_TEXT : SPORT_TEXT,
      siteName: url,
    }));

    const out = await runWebSearch({
      query: 'warsaw weather',
      history: [],
      provider,
      embeddings: fakeEmbeddings,
      embeddingModelReady: true,
      generate: noGen,
      today: '2026-07-20',
    });

    const read = out.sourceDocuments.filter(d => d.read).map(d => d.url);
    expect(read).toContain(buried.url);
  });

  it('drops results whose host does not match a site named in the question', async () => {
    const provider = new MockProvider({
      'transfermarkt top scorer for Poland site:transfermarkt.com': [
        {
          title: 'Transfermarkt page',
          url: 'https://www.transfermarkt.com/poland/topscorer',
          snippet: 'Poland top scorer this season on Transfermarkt',
        },
        {
          title: 'Other site',
          url: 'https://espn.com/poland/topscorer',
          snippet: 'Poland top scorer on ESPN',
        },
      ],
    });
    const out = await runWebSearch({
      query: 'check on transfermarkt.com who is the top scorer for Poland',
      history: [],
      provider,
      embeddings: fakeEmbeddings,
      embeddingModelReady: true,
      generate: async () =>
        '{"needs_search": true, "intent": "poland top scorer", "queries": ["transfermarkt top scorer for Poland"]}',
      today: '2026-07-20',
    });
    expect(out.sourceDocuments).toHaveLength(1);
    expect(out.sourceDocuments[0]!.url).toContain('transfermarkt.com');
  });

  describe('when a page cannot be read', () => {
    const readableExcept = (blocked: (url: string) => Error | null) =>
      (extractArticle as jest.Mock).mockImplementation(async (url: string) => {
        const failure = blocked(url);
        if (failure) {
          throw failure;
        }
        return { url, title: url, text: PHONE_TEXT, siteName: url };
      });

    it('searches the subject again away from the host that blocked the reader', async () => {
      const provider = new MockProvider({
        'Samsung Galaxy S25 price': [bareResult('https://shop.example/s25')],
        'Samsung Galaxy S25 -site:shop.example': [
          bareResult('https://samsung.com/s25'),
        ],
      });
      readableExcept(url =>
        url.includes('shop.example')
          ? new Error('Fetch failed: 403 Forbidden')
          : null,
      );
      const events: WebSearchProgressEvent[] = [];

      const out = await runWebSearch({
        query: 'Samsung Galaxy S25 price',
        history: [],
        provider,
        embeddings: null,
        embeddingModelReady: false,
        generate: noGen,
        onProgress: e => events.push(e),
        today: '2026-07-20',
      });

      expect(provider.calls).toContain('Samsung Galaxy S25 -site:shop.example');
      expect(out.telemetry.recovery[0]).toMatchObject({
        kind: 'primary-source',
      });
      expect(out.telemetry.rounds).toHaveLength(2);
      expect(out.context.join('\n')).toContain('Samsung Galaxy S25 price');
      expect(out.sourceDocuments.filter(d => d.read).map(d => d.url)).toEqual([
        'https://samsung.com/s25',
      ]);
    });

    it('scores the recovered pages once, together with the first round, from their raw text', async () => {
      const provider = new MockProvider({
        'Samsung Galaxy S25 price': [bareResult('https://shop.example/s25')],
        'Samsung Galaxy S25 -site:shop.example': [
          bareResult('https://samsung.com/s25'),
        ],
      });
      readableExcept(url =>
        url.includes('shop.example')
          ? new Error('Fetch failed: 403 Forbidden')
          : null,
      );
      (retrieveWebPassages as jest.Mock).mockClear();

      const out = await runWebSearch({
        query: 'Samsung Galaxy S25 price',
        history: [],
        provider,
        embeddings: fakeEmbeddings,
        embeddingModelReady: true,
        generate: noGen,
        today: '2026-07-20',
      });

      expect(out.telemetry.rounds).toHaveLength(2);
      // The first round read no page, so it had nothing to score.
      expect(retrieveWebPassages).toHaveBeenCalledTimes(1);
      const mergedCall = (retrieveWebPassages as jest.Mock).mock.calls.at(-1)!;
      const scored = mergedCall[0] as { url: string; content?: string }[];
      expect(scored.map(result => result.url)).toContain(
        'https://samsung.com/s25',
      );
      expect(
        scored.find(result => result.url === 'https://samsung.com/s25')
          ?.content,
      ).toBe(PHONE_TEXT.trim());
    });

    it('records why the page could not be read, and says so on the way past', async () => {
      const provider = new MockProvider({
        'Samsung Galaxy S25 price': [bareResult('https://shop.example/s25')],
      });
      readableExcept(() => new Error('Fetch failed: 403 Forbidden'));
      const events: WebSearchProgressEvent[] = [];

      const out = await runWebSearch({
        query: 'Samsung Galaxy S25 price',
        history: [],
        provider,
        embeddings: null,
        embeddingModelReady: false,
        generate: noGen,
        onProgress: e => events.push(e),
        today: '2026-07-20',
      });

      expect(out.telemetry.fetchFailures).toEqual([
        {
          url: 'https://shop.example/s25',
          host: 'shop.example',
          reason: 'blocked',
        },
      ]);
      expect(events).toContainEqual(
        expect.objectContaining({ type: 'failed', reason: 'blocked' }),
      );
      expect(events.some(e => e.type === 'recovering')).toBe(true);
    });

    it('retries the same host on another page when only that page was missing', async () => {
      const provider = new MockProvider({
        'Samsung Galaxy S25 price': [bareResult('https://shop.example/gone')],
        'site:shop.example Samsung Galaxy S25': [
          bareResult('https://shop.example/s25'),
        ],
      });
      readableExcept(url =>
        url.includes('/gone') ? new Error('Fetch failed: 404 Not Found') : null,
      );

      const out = await runWebSearch({
        query: 'Samsung Galaxy S25 price',
        history: [],
        provider,
        embeddings: null,
        embeddingModelReady: false,
        generate: noGen,
        today: '2026-07-20',
      });

      expect(provider.calls).toContain('site:shop.example Samsung Galaxy S25');
      expect(out.sourceDocuments.filter(d => d.read).map(d => d.url)).toEqual([
        'https://shop.example/s25',
      ]);
    });

    it('does not spend a second fetch on a host that just blocked us', async () => {
      const provider = new MockProvider({
        'Samsung Galaxy S25 price': [bareResult('https://shop.example/s25')],
        'Samsung Galaxy S25 -site:shop.example': [
          bareResult('https://shop.example/other'),
          bareResult('https://samsung.com/s25'),
        ],
      });
      readableExcept(url =>
        url.includes('shop.example')
          ? new Error('Fetch failed: 403 Forbidden')
          : null,
      );

      await runWebSearch({
        query: 'Samsung Galaxy S25 price',
        history: [],
        provider,
        embeddings: null,
        embeddingModelReady: false,
        generate: noGen,
        today: '2026-07-20',
      });

      const fetched = (extractArticle as jest.Mock).mock.calls.map(
        call => call[0],
      );
      expect(fetched).not.toContain('https://shop.example/other');
      expect(fetched).toContain('https://samsung.com/s25');
    });

    it('leaves a healthy search alone — no failures, no extra round', async () => {
      const provider = new MockProvider({
        'Samsung Galaxy S25 price': [bareResult('https://samsung.com/s25')],
      });
      readableExcept(() => null);

      const out = await runWebSearch({
        query: 'Samsung Galaxy S25 price',
        history: [],
        provider,
        embeddings: null,
        embeddingModelReady: false,
        generate: noGen,
        today: '2026-07-20',
      });

      expect(out.telemetry.fetchFailures).toEqual([]);
      expect(out.telemetry.recovery).toEqual([]);
      expect(out.telemetry.rounds).toHaveLength(1);
      expect(provider.calls).toEqual(['Samsung Galaxy S25 price']);
    });
  });

  it('reports the shortfall when retrieval is thin', async () => {
    const provider = new MockProvider({
      'warsaw weather forecast': [sportPage('https://sport.example/1')],
    });
    const events: WebSearchProgressEvent[] = [];
    const out = await runWebSearch({
      query: 'warsaw weather forecast',
      history: [],
      provider,
      embeddings: fakeEmbeddings,
      embeddingModelReady: true,
      generate: noGen,
      onProgress: e => events.push(e),
      today: '2026-07-20',
    });
    expect(out.telemetry.providerCalls).toBe(1);
    expect(out.telemetry.rounds).toHaveLength(1);
    expect(events.some(e => e.type === 'weak')).toBe(true);
  });

  it('drops the same article listed under a second id on the same host', async () => {
    const duplicate = (url: string): WebSearchResult => ({
      title: 'Warsaw weather - hourly forecast',
      url,
      snippet: 'weather temperature',
      content: WEATHER_TEXT,
    });
    const provider = new MockProvider({
      'warsaw weather': [
        duplicate('https://forecast.example/krakow-306020'),
        duplicate('https://forecast.example/krakow-306021'),
        weatherPage('https://other.example/1'),
      ],
    });

    const out = await runWebSearch({
      query: 'warsaw weather',
      history: [],
      provider,
      embeddings: fakeEmbeddings,
      embeddingModelReady: true,
      generate: noGen,
      today: '2026-07-20',
    });

    const urls = out.sourceDocuments.map(source => source.url);
    expect(urls).toContain('https://forecast.example/krakow-306020');
    expect(urls).not.toContain('https://forecast.example/krakow-306021');
    expect(urls).toContain('https://other.example/1');
  });

  it('drops a same-host page whose body repeats one already read', async () => {
    const reprint = (url: string, title: string): WebSearchResult => ({
      title,
      url,
      snippet: 'weather temperature',
      content: WEATHER_TEXT,
    });
    const provider = new MockProvider({
      'warsaw weather': [
        reprint('https://forecast.example/a', 'Warsaw weather today'),
        reprint('https://forecast.example/b', 'Warsaw forecast'),
        weatherPage('https://other.example/1'),
      ],
    });

    const out = await runWebSearch({
      query: 'warsaw weather',
      history: [],
      provider,
      embeddings: fakeEmbeddings,
      embeddingModelReady: true,
      generate: noGen,
      today: '2026-07-20',
    });

    const urls = out.sourceDocuments.map(source => source.url);
    expect(urls).toContain('https://forecast.example/a');
    expect(urls).not.toContain('https://forecast.example/b');
    expect(urls).toContain('https://other.example/1');
  });

  it('loads the embedding module around transient retrieval', async () => {
    const provider = new MockProvider({
      'warsaw weather': [weatherPage('https://weather.example/1')],
    });

    await runWebSearch({
      query: 'warsaw weather',
      history: [],
      provider,
      embeddings: fakeEmbeddings,
      embeddingModelReady: true,
      generate: noGen,
      today: '2026-07-20',
    });

    expect(fakeEmbeddings.runWithLoadedModel).toHaveBeenCalled();
    expect(fakeEmbeddings.release).toHaveBeenCalled();
  });

  it('evicts the LLM around every embedding step', async () => {
    const provider = new MockProvider({
      'warsaw weather': [weatherPage('https://weather.example/1')],
    });
    const order: string[] = [];
    const calls = { count: 0 };
    const isolateEmbeddings = async <T>(
      operation: () => Promise<T>,
    ): Promise<T> => {
      calls.count += 1;
      order.push('offload');
      const result = await operation();
      order.push('restore');
      return result;
    };
    const embeddings = createEncoderEmbeddings({
      load: async () => {
        order.push('load');
        return true;
      },
      release: () => order.push('release'),
      borrow: async work =>
        work({ encode: async (text: string) => axisOf(text) } as never),
      prefixes: { query: '', document: '' },
    });

    await runWebSearch({
      query: 'warsaw weather',
      history: [],
      provider,
      embeddings,
      embeddingModelReady: true,
      generate: noGen,
      isolateEmbeddings,
      today: '2026-07-20',
    });

    expect(calls.count).toBeGreaterThan(0);
    // The embedding model is gone before the chat model comes back.
    expect(order).toEqual(['offload', 'load', 'release', 'restore']);
  });

  it.each([
    ['reports it could not', async () => false],
    [
      'throws',
      async (): Promise<boolean> => {
        throw new Error('out of memory');
      },
    ],
  ])(
    'keeps the pages it read when the embedding model load %s',
    async (_, load) => {
      const provider = new MockProvider({
        'warsaw weather': [weatherPage('https://weather.example/1')],
      });
      const release = jest.fn();
      const embeddings = createEncoderEmbeddings({
        load,
        release,
        borrow: async () => undefined,
        prefixes: { query: '', document: '' },
      });

      const out = await runWebSearch({
        query: 'warsaw weather',
        history: [],
        provider,
        embeddings,
        embeddingModelReady: true,
        generate: noGen,
        today: '2026-07-20',
      });

      expect(out.sourceDocuments).toHaveLength(1);
      expect(out.context.join('\n')).toContain('weather');
      expect(release).toHaveBeenCalledTimes(1);
    },
  );

  it('does not load the embedding model when no page gave any text', async () => {
    const provider = new MockProvider({});

    await runWebSearch({
      query: 'warsaw weather',
      history: [],
      provider,
      embeddings: fakeEmbeddings,
      embeddingModelReady: true,
      generate: noGen,
      today: '2026-07-20',
    });

    expect(provider.calls.length).toBeGreaterThan(0);
    expect(fakeEmbeddings.runWithLoadedModel).not.toHaveBeenCalled();
  });

  it('does not load the embedding model once the search was stopped', async () => {
    const controller = new AbortController();
    const provider = new MockProvider({
      'warsaw weather': [weatherPage('https://weather.example/1')],
    });
    const search = provider.search.bind(provider);
    provider.search = async (query: string) => {
      const found = await search(query);
      controller.abort();
      return found;
    };

    const out = await runWebSearch({
      query: 'warsaw weather',
      history: [],
      provider,
      embeddings: fakeEmbeddings,
      embeddingModelReady: true,
      generate: noGen,
      signal: controller.signal,
      today: '2026-07-20',
    });

    expect(out.telemetry.aborted).toBe('stopped');
    expect(fakeEmbeddings.runWithLoadedModel).not.toHaveBeenCalled();
  });

  it('lean path (no embeddings) trusts extracted content and does not correct', async () => {
    const provider = new MockProvider({
      'warsaw weather': [weatherPage('https://weather.example/1')],
    });
    const out = await runWebSearch({
      query: 'warsaw weather',
      history: [],
      provider,
      embeddings: null,
      embeddingModelReady: false,
      generate: noGen,
      today: '2026-07-20',
    });
    expect(out.telemetry.providerCalls).toBe(1);
    expect(out.context.join('\n')).toContain('weather');
  });
});

describe('a subject no fetched page names', () => {
  const illusionsPage = (url: string): WebSearchResult => ({
    title: 'Hours and ticketing - Museum of Illusions Krakow',
    url,
    snippet: 'Opening hours: Monday-Friday 10 AM-7 PM',
    content:
      'Museum of Illusions Krakow opening hours and ticketing. Adults PLN 59. '.repeat(
        8,
      ),
  });

  const ask = async (query: string, searchQuery: string) =>
    runWebSearch({
      query,
      history: [],
      provider: new MockProvider({
        [searchQuery]: [
          illusionsPage('https://a.example/1'),
          illusionsPage('https://b.example/2'),
        ],
      }),
      embeddings: fakeEmbeddings,
      embeddingModelReady: true,
      generate: async () =>
        `{"needs_search": true, "intent": "opening hours", "queries": ["${searchQuery}"]}`,
      today: '2026-07-20',
    });

  it('reports no results rather than answering about a different subject', async () => {
    const out = await ask(
      'What are the opening hours of the Museum of Imaginary Instruments in Krakow',
      'Museum of Imaginary Instruments Krakow opening hours',
    );

    expect(out.context).toEqual([]);
    expect(out.sourceDocuments).toEqual([]);
    expect(out.telemetry.unnamedSubjects).toEqual(['Imaginary Instruments']);
  });

  it('leaves a question the pages do name alone', async () => {
    const out = await ask(
      'What are the opening hours of the Museum of Illusions in Krakow',
      'Museum of Illusions Krakow opening hours',
    );

    expect(out.context.length).toBeGreaterThan(0);
    expect(out.telemetry.unnamedSubjects).toBeUndefined();
  });
});

describe('runWebSearch — reusing a previous turn', () => {
  const run = (provider: MockProvider, useCache: boolean) =>
    runWebSearch({
      query: 'warsaw weather',
      history: [],
      provider,
      embeddings: null,
      embeddingModelReady: false,
      generate: noGen,
      today: '2026-07-20',
      useCache,
    });

  beforeEach(() => {
    clearWebCaches();
    (extractArticle as jest.Mock).mockResolvedValue({
      url: 'https://weather.example/1',
      title: 'Warsaw weather',
      text: WEATHER_TEXT,
      siteName: 'weather.example',
    });
  });
  afterEach(() => clearWebCaches());

  it('serves the second identical question without touching the network', async () => {
    const provider = new MockProvider({
      'warsaw weather': [bareResult('https://weather.example/1')],
    });

    const first = await run(provider, true);
    const second = await run(provider, true);

    expect(first.telemetry.providerCalls).toBe(1);
    expect(second.telemetry.providerCalls).toBe(0);
    expect(provider.calls).toHaveLength(1);
    expect(extractArticle).toHaveBeenCalledTimes(1);
    expect(second.context.join('\n')).toContain('weather');
  });

  it('stays off unless the caller asks for it, so the eval harness is unaffected', async () => {
    const provider = new MockProvider({
      'warsaw weather': [bareResult('https://weather.example/1')],
    });

    await run(provider, false);
    await run(provider, false);

    expect(provider.calls).toHaveLength(2);
    expect(extractArticle).toHaveBeenCalledTimes(2);
  });

  it('does not cache a page that gave no text, so a bot wall is retried next time', async () => {
    const provider = new MockProvider({
      'warsaw weather': [bareResult('https://weather.example/1')],
    });
    (extractArticle as jest.Mock).mockResolvedValueOnce({
      url: 'https://weather.example/1',
      title: 'Just a moment...',
      text: '',
      siteName: 'weather.example',
    });

    await run(provider, true);
    const second = await run(provider, true);

    expect(extractArticle).toHaveBeenCalledTimes(2);
    expect(second.context.join('\n')).toContain('weather');
  });

  it('does not cache an empty SERP, which is as likely to be a bot wall', async () => {
    const provider = new MockProvider({ 'warsaw weather': [] });

    await run(provider, true);
    await run(provider, true);

    expect(provider.calls).toHaveLength(2);
  });
});

describe('searching the question itself is a fallback, not a habit', () => {
  const plan =
    '{"needs_search": true, "intent": "weather", "queries": ["Wetter Warschau Vorhersage"]}';

  it('leaves the question unsearched when the plan already found enough', async () => {
    const provider = new MockProvider({
      'Wetter Warschau Vorhersage': [
        weatherPage('https://a.example/1'),
        weatherPage('https://b.example/2'),
        weatherPage('https://c.example/3'),
      ],
    });
    await runWebSearch({
      query: 'Wie ist das Wetter in Warschau?',
      history: [],
      provider,
      embeddings: fakeEmbeddings,
      embeddingModelReady: true,
      generate: async () => plan,
      today: '2026-07-20',
    });
    expect(provider.calls).toEqual(['Wetter Warschau Vorhersage']);
  });

  it('searches the question when the plan came back nearly empty', async () => {
    const provider = new MockProvider({
      'Wetter Warschau Vorhersage': [weatherPage('https://a.example/1')],
      'Wie ist das Wetter in Warschau?': [
        weatherPage('https://d.example/4'),
        weatherPage('https://e.example/5'),
      ],
    });
    await runWebSearch({
      query: 'Wie ist das Wetter in Warschau?',
      history: [],
      provider,
      embeddings: fakeEmbeddings,
      embeddingModelReady: true,
      generate: async () => plan,
      today: '2026-07-20',
    });
    expect(provider.calls).toContain('Wie ist das Wetter in Warschau?');
  });
});

describe('runWebSearch — the deadline and the stop listener are released on every exit', () => {
  const planned =
    '{"needs_search": true, "intent": "weather", "kind": "fact", "queries": ["warsaw weather"]}';

  it('clears the deadline when the search throws after the gate', async () => {
    jest.useFakeTimers();
    try {
      const provider = new MockProvider({
        'warsaw weather': [weatherPage('https://weather.example/1')],
      });
      await expect(
        runWebSearch({
          query: 'warsaw weather',
          history: [],
          provider,
          embeddings: fakeEmbeddings,
          embeddingModelReady: true,
          generate: async () => planned,
          searchTimeoutMs: 5000,
          onProgress: event => {
            if (event.type === 'searching') {
              throw new Error('boom');
            }
          },
          today: '2026-07-20',
        }),
      ).rejects.toThrow('boom');
      expect(jest.getTimerCount()).toBe(0);
    } finally {
      jest.useRealTimers();
    }
  });

  it('stops listening to the caller once it has returned', async () => {
    const controller = new AbortController();
    const provider = new MockProvider({
      'warsaw weather': [weatherPage('https://weather.example/1')],
    });
    const events: WebSearchProgressEvent[] = [];
    const out = await runWebSearch({
      query: 'warsaw weather',
      history: [],
      provider,
      embeddings: fakeEmbeddings,
      embeddingModelReady: true,
      generate: async () => planned,
      signal: controller.signal,
      searchTimeoutMs: 5000,
      onProgress: event => events.push(event),
      today: '2026-07-20',
    });
    expect(out.telemetry.aborted).toBeUndefined();

    controller.abort();

    expect(out.telemetry.aborted).toBeUndefined();
    expect(events.some(event => event.type === 'timeout')).toBe(false);
  });
});

describe('search region follows the question language', () => {
  class RegionProvider implements WebSearchProvider {
    readonly id = 'region';
    readonly regions: (string | undefined)[] = [];
    isReady() {
      return true;
    }
    async search(
      _query: string,
      options?: { region?: string },
    ): Promise<WebSearchResult[]> {
      this.regions.push(options?.region);
      return [weatherPage('https://forecast.example/1')];
    }
  }

  beforeEach(() => clearWebCaches());

  it('asks for German results when the question is German', async () => {
    const provider = new RegionProvider();
    await runWebSearch({
      query: 'wie ist das Wetter heute in Warschau',
      history: [],
      provider,
      embeddings: fakeEmbeddings,
      embeddingModelReady: true,
      generate: noGen,
      today: '2026-07-20',
    });
    expect(provider.regions[0]).toBe('de-de');
  });

  it('leaves the region open for an English question', async () => {
    const provider = new RegionProvider();
    await runWebSearch({
      query: 'warsaw weather today',
      history: [],
      provider,
      embeddings: fakeEmbeddings,
      embeddingModelReady: true,
      generate: noGen,
      today: '2026-07-20',
    });
    expect(provider.regions[0]).toBeUndefined();
  });
});
