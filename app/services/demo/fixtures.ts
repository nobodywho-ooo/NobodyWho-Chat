import type { AppLanguage } from 'i18n';
import type { Model, WebSource } from 'types';

import da from './fixtures/da.json';
import en from './fixtures/en.json';
import es from './fixtures/es.json';
import fr from './fixtures/fr.json';
import pt from './fixtures/pt.json';
import catalogueModels from './fixtures/models.json';

// What a store screenshot can open on, in store order: three conversations,
// the Models screen and the voice assistant.
export const DEMO_SCENES = ['chat', 'models', 'image', 'web', 'voice'] as const;
export type DemoScene = (typeof DEMO_SCENES)[number];

export const CONVERSATION_SCENES = ['chat', 'image', 'web'] as const;
export type ConversationScene = (typeof CONVERSATION_SCENES)[number];

export const isDemoScene = (value: unknown): value is DemoScene =>
  DEMO_SCENES.includes(value as DemoScene);

export interface DemoMessage {
  role: 'user' | 'assistant';
  content: string;
  /** Assistant only: the reasoning shown in the "Thoughts" block. */
  thinking?: string;
  /** User only: attach the demo photo (screenshots/fixtures/photo.jpg). */
  image?: boolean;
  tokensPerSecond?: number;
  /** Milliseconds. */
  timeToFirstToken?: number;
  /** Milliseconds; shows the web search block and its duration. */
  webSearchMs?: number;
  /** Listed in the web search block, in order; the answer cites them. */
  webSources?: WebSource[];
}

export interface DemoConversation {
  title: string;
  messages: DemoMessage[];
}

export interface DemoFixtures {
  /** What the fake model answers when someone sends a message in demo mode. */
  cannedReply: string;
  scenes: Record<ConversationScene, DemoConversation>;
  /** Extra conversations, only there to fill the sidebar / drawer list. */
  history: { title: string; daysAgo: number }[];
}

// One file per app language, edited by hand: app/services/demo/fixtures/*.json.
// A language without its own file falls back to English.
const FIXTURES: Partial<Record<AppLanguage, DemoFixtures>> = {
  en: en as DemoFixtures,
  da: da as DemoFixtures,
  fr: fr as DemoFixtures,
  es: es as DemoFixtures,
  pt: pt as DemoFixtures,
};

export const demoFixtures = (language: AppLanguage): DemoFixtures =>
  FIXTURES[language] ?? (en as DemoFixtures);

// Entries copied from the model catalogue (v1.5.0), shown as installed.
export const CATALOGUE_MODELS = catalogueModels as Model[];
