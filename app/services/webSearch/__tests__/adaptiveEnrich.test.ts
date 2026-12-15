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

jest.mock('../url/extractArticle', () => ({
  ...jest.requireActual('../url/extractArticle'),
  extractArticle: jest.fn(),
}));

import { extractArticle } from '../url/extractArticle';
import { runWebSearch, type RunWebSearchInput } from '../runWebSearch';
import { WEB_RETRIEVAL_FETCH_TOP_N } from '../constants/web';

const axisOf = (text: string): number[] => {
  const lower = text.toLowerCase();
  const weather = /weather|temperature/.test(lower) ? 1 : 0;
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

const bare = (url: string): WebSearchResult => ({
  title: 'Result',
  url,
  snippet: 'snippet',
});

const WEATHER_TEXT =
  'Warsaw weather today: 21C, sunny, light wind, temperature high. '.repeat(12);
const SPORT_TEXT =
  'Football match score last night in the league recap report. '.repeat(12);

class MockProvider implements WebSearchProvider {
  readonly id = 'mock';
  calls: string[] = [];
  constructor(private readonly results: WebSearchResult[]) {}
  isReady() {
    return true;
  }
  async search(query: string): Promise<WebSearchResult[]> {
    this.calls.push(query);
    return this.results;
  }
}

const setup = (offTopic: string[]) => {
  const urls = [1, 2, 3, 4, 5].map(n => `https://page${n}.example/`);
  (extractArticle as jest.Mock).mockImplementation(async (url: string) => ({
    text: offTopic.includes(url) ? SPORT_TEXT : WEATHER_TEXT,
  }));
  return new MockProvider(urls.map(bare));
};

const run = (provider: WebSearchProvider) =>
  runWebSearch({
    query: 'warsaw weather',
    history: [],
    provider,
    embeddings: fakeEmbeddings,
    embeddingModelReady: true,
    generate: async () => '',
    today: '2026-07-20',
  });

beforeEach(() => {
  jest.clearAllMocks();
  jest.spyOn(console, 'warn').mockImplementation(() => {});
});
afterEach(() => (console.warn as jest.Mock).mockRestore());

describe('memory-constrained retrieval path', () => {
  it('ranks by keyword instead of embeddings when the device is low on memory', async () => {
    const provider = setup([]);

    const out = await runWebSearch({
      query: 'warsaw weather',
      history: [],
      provider,
      embeddings: fakeEmbeddings,
      embeddingModelReady: true,
      generate: async () => '',
      today: '2026-07-20',
      lowMemory: true,
    });

    expect(fakeEmbeddings.embedQuery).not.toHaveBeenCalled();
    expect(fakeEmbeddings.embedDocument).not.toHaveBeenCalled();
    expect(out.context.join('\n')).toContain('weather');
  });
});

describe('adaptive enrichment', () => {
  it('stops after the first wave when it already answers the query', async () => {
    const provider = setup([]);
    const out = await run(provider);

    const round1 = out.telemetry.rounds[0]!;
    expect(round1.enrichWaves).toBe(1);
    expect(round1.enrichedPages).toBe(2);
    expect(extractArticle).toHaveBeenCalledTimes(2);
    expect(round1.label).toBe('correct');
    expect(out.context.join('\n')).toContain('weather');
  });

  it('escalates to the top-N ceiling when the first wave is off-topic', async () => {
    const provider = setup([
      'https://page1.example/',
      'https://page2.example/',
    ]);
    const out = await run(provider);

    const round1 = out.telemetry.rounds[0]!;
    expect(round1.enrichWaves).toBe(2);
    expect(round1.enrichedPages).toBe(4);
    expect(extractArticle).toHaveBeenCalledTimes(4);
    expect(round1.label).toBe('correct');
    expect(out.context.join('\n')).toContain('weather');
  });

  it('escalates no further than the ceiling when nothing ever qualifies', async () => {
    const provider = setup(
      [1, 2, 3, 4, 5].map(n => `https://page${n}.example/`),
    );
    const out = await run(provider);

    const round1 = out.telemetry.rounds[0]!;
    expect(round1.enrichedPages).toBe(WEB_RETRIEVAL_FETCH_TOP_N);
    expect(round1.enrichWaves).toBe(3);
    expect(extractArticle).toHaveBeenCalledTimes(WEB_RETRIEVAL_FETCH_TOP_N);
  });

  it('replaces dead pages inside the wave instead of spending the budget on them', async () => {
    const urls = [1, 2, 3, 4, 5].map(n => `https://page${n}.example/`);
    (extractArticle as jest.Mock).mockImplementation(async (url: string) => {
      if (url === urls[0] || url === urls[1]) {
        throw new Error('dead');
      }
      return { text: WEATHER_TEXT };
    });
    const provider = new MockProvider(urls.map(bare));

    const out = await run(provider);

    const round1 = out.telemetry.rounds[0]!;
    expect(round1.enrichWaves).toBe(1);
    expect(round1.contentCount).toBeGreaterThanOrEqual(2);
    expect(round1.label).toBe('correct');
    expect(extractArticle).toHaveBeenCalledTimes(4);
    expect(out.context.join('\n')).toContain('weather');
  });

  it('does not re-fetch a page that failed enrichment as the wave widens', async () => {
    const urls = [1, 2, 3, 4, 5].map(n => `https://page${n}.example/`);
    const calls: string[] = [];
    (extractArticle as jest.Mock).mockImplementation(async (url: string) => {
      calls.push(url);
      return { text: url === urls[0] ? '' : SPORT_TEXT };
    });
    const provider = new MockProvider(urls.map(bare));

    await run(provider);

    expect(calls.filter(url => url === urls[0])).toHaveLength(1);
    expect(calls.length).toBeGreaterThan(1);
  });

  it('re-ranks a widened page set without re-embedding what it already embedded', async () => {
    const provider = setup([
      'https://page1.example/',
      'https://page2.example/',
    ]);
    await run(provider);

    const embedded = (fakeEmbeddings.embedDocument as jest.Mock).mock.calls.map(
      call => call[0] as string,
    );
    expect(embedded.length).toBeGreaterThan(0);
    expect(new Set(embedded).size).toBe(embedded.length);
    expect(fakeEmbeddings.embedQuery).toHaveBeenCalledTimes(1);
  });
});

describe('embedding model lifecycle', () => {
  const OFF_TOPIC_FIRST_WAVE = [
    'https://page1.example/',
    'https://page2.example/',
  ];

  const slot = () => {
    const load = jest.fn(async () => true);
    const release = jest.fn();
    const embeddings = createEncoderEmbeddings({
      load,
      release,
      borrow: async work =>
        work({ encode: async (text: string) => axisOf(text) } as never),
      prefixes: { query: '', document: '' },
    });

    return { load, release, embeddings };
  };

  const search = (
    provider: WebSearchProvider,
    embeddings: WebEmbeddings,
    extra: Partial<RunWebSearchInput> = {},
  ) =>
    runWebSearch({
      query: 'warsaw weather',
      history: [],
      provider,
      embeddings,
      embeddingModelReady: true,
      generate: async () => '',
      today: '2026-07-20',
      ...extra,
    });

  // Pages past the first wave never answer until the run is aborted.
  const hangAfterFirstWave = (onReached: () => void) =>
    (extractArticle as jest.Mock).mockImplementation(
      async (url: string, _timeoutMs: number, abort?: AbortSignal) => {
        if (OFF_TOPIC_FIRST_WAVE.includes(url)) {
          return { text: SPORT_TEXT };
        }

        return new Promise(resolve => {
          abort?.addEventListener('abort', () => resolve({ text: '' }));
          onReached();
        });
      },
    );

  it('loads the model once for every scoring wave and frees it once at the end', async () => {
    const provider = setup(
      [1, 2, 3, 4, 5].map(n => `https://page${n}.example/`),
    );
    const { load, release, embeddings } = slot();

    const out = await search(provider, embeddings);

    expect(out.telemetry.rounds[0]!.enrichWaves).toBe(3);
    expect(load).toHaveBeenCalledTimes(1);
    expect(release).toHaveBeenCalledTimes(1);
  });

  it('frees the model as soon as the search is stopped', async () => {
    const provider = setup(OFF_TOPIC_FIRST_WAVE);
    const { load, release, embeddings } = slot();
    const controller = new AbortController();
    let releasedAtStop = -1;
    hangAfterFirstWave(() => {
      if (!controller.signal.aborted) {
        controller.abort();
        releasedAtStop = release.mock.calls.length;
      }
    });

    const out = await search(provider, embeddings, {
      signal: controller.signal,
    });

    expect(out.telemetry.aborted).toBe('stopped');
    expect(load).toHaveBeenCalledTimes(1);
    expect(releasedAtStop).toBe(1);
    expect(release).toHaveBeenCalledTimes(1);
  });

  it('frees the model as soon as the search times out', async () => {
    jest.useFakeTimers();

    try {
      const provider = setup(OFF_TOPIC_FIRST_WAVE);
      const { load, release, embeddings } = slot();
      let reached: () => void = () => {};
      const reachedSecondWave = new Promise<void>(
        resolve => (reached = resolve),
      );
      hangAfterFirstWave(() => reached());

      const searching = search(provider, embeddings, {
        searchTimeoutMs: 30_000,
      });
      await reachedSecondWave;

      expect(load).toHaveBeenCalledTimes(1);
      expect(release).not.toHaveBeenCalled();

      await jest.advanceTimersByTimeAsync(30_000);

      expect(release).toHaveBeenCalledTimes(1);

      const out = await searching;

      expect(out.telemetry.aborted).toBe('timeout');
      expect(release).toHaveBeenCalledTimes(1);
    } finally {
      jest.useRealTimers();
    }
  });

  it('frees the model when the search fails after loading it', async () => {
    const provider = setup([]);
    const { load, release, embeddings } = slot();

    await expect(
      search(provider, embeddings, {
        onProgress: event => {
          if (event.type === 'done') {
            throw new Error('progress listener failed');
          }
        },
      }),
    ).rejects.toThrow('progress listener failed');

    expect(load).toHaveBeenCalledTimes(1);
    expect(release).toHaveBeenCalledTimes(1);
  });
});
