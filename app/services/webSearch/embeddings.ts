import type { Encoder } from 'react-native-nobodywho';

import { truncateToTokenBudget } from './text/textChunking';

export interface WebEmbeddings {
  // Loads the model on the first call and keeps it for the calls after, until
  // release(). A load that failed is not retried before release() either.
  runWithLoadedModel<T>(operation: () => Promise<T>): Promise<T>;
  // Frees the model, or cancels its load if still under way. Safe to call at
  // any time and more than once; a no-op when nothing was loaded.
  release(): void;
  embedQuery(text: string): Promise<number[]>;
  embedDocument(text: string): Promise<number[]>;
}

export interface EmbeddingPrefixes {
  query: string;
  document: string;
}

const NO_PREFIXES: EmbeddingPrefixes = { query: '', document: '' };

const PREFIXES_BY_FAMILY: [string, EmbeddingPrefixes][] = [
  [
    'embeddinggemma',
    {
      query: 'task: search result | query: ',
      document: 'title: none | text: ',
    },
  ],
  ['nomic', { query: 'search_query: ', document: 'search_document: ' }],
  ['e5', { query: 'query: ', document: 'passage: ' }],
  [
    'qwen3-embedding',
    {
      query:
        'Instruct: Given a web search query, retrieve relevant passages that answer the query\nQuery: ',
      document: '',
    },
  ],
  ['lfm', { query: 'query: ', document: 'document: ' }],
];

export const embeddingPrefixesFor = (family: string): EmbeddingPrefixes => {
  const key = family.toLowerCase();

  return (
    PREFIXES_BY_FAMILY.find(([needle]) => key.includes(needle))?.[1] ??
    NO_PREFIXES
  );
};

interface EncoderEmbeddingsOptions {
  load: () => Promise<boolean>;
  release: () => void;
  borrow: <R>(work: (encoder: Encoder) => Promise<R>) => Promise<R | undefined>;
  prefixes: EmbeddingPrefixes;
}

export const createEncoderEmbeddings = ({
  load,
  release: dispose,
  borrow,
  prefixes,
}: EncoderEmbeddingsOptions): WebEmbeddings => {
  // The load every operation waits on, shared until release() drops it.
  let loading: Promise<boolean> | undefined;

  const embed = async (text: string): Promise<number[]> => {
    const vector = await borrow(encoder => encoder.encode(text));

    if (!vector) {
      throw new Error('Embedding model is not loaded');
    }

    return vector;
  };

  return {
    async runWithLoadedModel<T>(operation: () => Promise<T>): Promise<T> {
      loading ??= load();

      if (!(await loading)) {
        throw new Error('Embedding model could not be loaded');
      }

      return operation();
    },

    release() {
      if (!loading) {
        return;
      }

      loading = undefined;
      // The slot's teardown waits for an encode still running, and a dispose
      // landing mid-load makes that load give up — so this is safe at any time.
      dispose();
    },

    embedQuery: text =>
      embed(truncateToTokenBudget(`${prefixes.query}${text}`)),

    embedDocument: text =>
      embed(truncateToTokenBudget(`${prefixes.document}${text}`)),
  };
};
