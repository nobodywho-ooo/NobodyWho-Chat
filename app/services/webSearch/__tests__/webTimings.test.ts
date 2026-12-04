import type {
  ExtractedArticle,
  WebSearchProvider,
  WebSearchResult,
} from '../types';
import { runWebSearch } from '../runWebSearch';
import { clearWebCaches } from '../cache/webCache';

const QUESTION = 'Who founded Zorblax Industries?';
const PAGE_BODY = `Zorblax Industries was founded by Ada Quill. ${'general company profile. '.repeat(8)}`;

class MockProvider implements WebSearchProvider {
  readonly id = 'mock';
  isReady() {
    return true;
  }
  async search(): Promise<WebSearchResult[]> {
    return [
      {
        title: 'Zorblax',
        url: 'https://a.example/zorblax',
        snippet: 'Zorblax Industries',
      },
    ];
  }
}

const fetchWithExtraction = async (
  url: string,
  _timeoutMs?: number,
  _signal?: AbortSignal,
  onExtractMs?: (ms: number) => void,
): Promise<ExtractedArticle> => {
  onExtractMs?.(7);
  return { url, title: url, text: PAGE_BODY, siteName: url };
};

const plannerJson = async () =>
  JSON.stringify({
    needs_search: true,
    intent: 'founder',
    kind: 'fact',
    queries: ['Zorblax Industries founder'],
  });

beforeEach(() => {
  clearWebCaches();
  jest.spyOn(console, 'warn').mockImplementation(() => {});
  jest.spyOn(console, 'log').mockImplementation(() => {});
});
afterEach(() => jest.restoreAllMocks());

const run = () =>
  runWebSearch({
    query: QUESTION,
    history: [],
    provider: new MockProvider(),
    embeddings: null,
    embeddingModelReady: false,
    generate: plannerJson,
    fetchArticle: fetchWithExtraction,
    today: '2026-07-20',
  });

describe('web stage timings', () => {
  it('records the fast planner, per-query search, per-page fetch and extraction, and ranking', async () => {
    const { telemetry } = await run();
    const timings = telemetry.timings!;

    expect(timings.plannerMs).toEqual(expect.any(Number));
    expect(timings.planner).toBe('fast');
    expect(timings.searches[0]).toEqual({
      query: QUESTION,
      ms: expect.any(Number),
    });
    expect(timings.pages[0]).toEqual({
      host: 'a.example',
      ms: expect.any(Number),
      extractMs: 7,
    });
    expect(timings.embedRankMs).toEqual(expect.any(Number));
  });

  it('marks a repeated query as served from the cache', async () => {
    const withCache = () =>
      runWebSearch({
        query: QUESTION,
        history: [],
        provider: new MockProvider(),
        embeddings: null,
        embeddingModelReady: false,
        generate: plannerJson,
        fetchArticle: fetchWithExtraction,
        today: '2026-07-20',
        useCache: true,
      });
    await withCache();
    const { telemetry } = await withCache();

    expect(telemetry.timings!.searches[0]).toMatchObject({ cached: true });
    expect(telemetry.timings!.pages[0]).toMatchObject({ cached: true });
  });
});
