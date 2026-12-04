export type SourceKind = 'document' | 'web';

export interface SourceDocument {
  documentId?: number;
  name: string;
  passage?: string;
  similarity?: number;
  kind?: SourceKind;
  url?: string;
  query?: string;
  sourceQuery?: string;
  used?: boolean;
  read?: boolean;
  sourceNumber?: number;
}

export const sourceKind = (source: SourceDocument): SourceKind =>
  source.kind ?? 'document';

export interface StructuredProduct {
  name?: string;
  price?: string;
  currency?: string;
  availability?: string;
}

export interface WebSearchResult {
  title: string;
  url: string;
  snippet: string;
  content?: string;
  publishedAt?: string;
  sourceQuery?: string;
  product?: StructuredProduct;
}

export interface ExtractedArticle {
  url: string;
  title: string;
  text: string;
  excerpt?: string;
  byline?: string;
  siteName?: string;
  product?: StructuredProduct;
}

export interface WebSourceDocument extends SourceDocument {
  kind: 'web';
  url: string;
  query?: string;
  used?: boolean;
}

export interface WebContext {
  context: string[];
  sourceDocuments: WebSourceDocument[];
}

export interface WebSearchProviderOptions {
  signal?: AbortSignal;
  maxResults?: number;
  region?: string;
  onEngine?: (engine: {
    id: string;
    index: number;
    resultCount: number;
  }) => void;
}

export interface WebSearchProvider {
  readonly id: string;
  search(
    query: string,
    options?: WebSearchProviderOptions,
  ): Promise<WebSearchResult[]>;
  isReady?(): boolean;
  isChallengeActive?(): boolean;
}

export interface WebSearchTiming {
  query: string;
  ms: number;
  cached?: boolean;
}

export interface WebPageTiming {
  host: string;
  ms: number;
  extractMs?: number;
  cached?: boolean;
}

export type WebPlannerPath = 'llm' | 'fast';

export interface WebTimings {
  plannerMs?: number;
  planner?: WebPlannerPath;
  searches: WebSearchTiming[];
  pages: WebPageTiming[];
  embedRankMs: number;
}
