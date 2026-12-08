import { Platform, Settings } from 'react-native';
import { isEmulatorSync } from 'react-native-device-info';
import {
  EncodingType,
  deleteAsync,
  documentDirectory,
  getInfoAsync,
  makeDirectoryAsync,
  readAsStringAsync,
  writeAsStringAsync,
} from 'expo-file-system/legacy';
import { getDatabase, getStorage, setAppState } from 'database';
import { APP_LANGUAGES, AppLanguage, setLanguagePreference } from 'i18n';
import { insertModel } from 'repositories';
import { log, resolveMessageDocumentPath, toFileUri } from 'helpers';
import { Model, ModelPipeline } from 'types';

import {
  CATALOGUE_MODELS,
  CONVERSATION_SCENES,
  ConversationScene,
  DemoMessage,
  DemoScene,
  demoFixtures,
  isDemoScene,
} from './fixtures';
import { DEMO_PHOTO_BASE64, DEMO_PHOTO_NAME } from './fixtures/photo';
import { setDemoState } from './demoState';

export { isDemoMode, takeDemoInitialRoute } from './demoState';

// Demo mode: fake conversations and fake installed models, for store
// screenshots taken without downloading any model. See screenshots/README.md.
//
// It is switched on by launch arguments (what Maestro's `launchApp: arguments`
// sends) and ONLY on a simulator or emulator, so it can never touch a real
// user's data:
//   demoScene   chat | models | image | web | voice — what the app opens on
//   demoLocale  en | da | fr | es | pt — app language, and fixtures to use
//
// iOS reads them from NSUserDefaults (launch arguments land in its argument
// domain); Android's MainActivity copies the intent extras into
// demo-launch.json in the documents directory.

export interface DemoOptions {
  scene: DemoScene;
  language: AppLanguage;
}

// --- Models ------------------------------------------------------------------
// Catalogue entries (fixtures/models.json), so the Models screen lists them as
// installed under their real names. None has files on disk: in demo mode their
// engines are stand-ins (DemoChatEngine, and empty voice / embedding engines).

const catalogueModel = (id: number): Model => {
  const model = CATALOGUE_MODELS.find(entry => entry.id === id);

  if (!model) {
    throw new Error(`demo mode: model ${id} missing from fixtures/models.json`);
  }

  return model;
};

const LFM3 = catalogueModel(26);
const QWEN_3_5_800M = catalogueModel(5);
const GEMMA_4_E2B = catalogueModel(28);
const SUPERTONIC = catalogueModel(7);
const WHISPER = catalogueModel(10);
const SILERO_VAD = catalogueModel(12);
const EMBEDDING_GEMMA = catalogueModel(30);

// Not a catalogue model: looks like the Apple Foundation Models row
// (appleFoundationModel), under its own id so the real one is left alone.
const APPLE_INTELLIGENCE: Model = {
  id: 990_003,
  name: 'Apple Intelligence',
  sizeGB: 0,
  parameterCountBillions: 20,
  author: 'Apple',
  family: 'apple',
  thinking: true,
  toolCalling: true,
  huggingfaceUrl: '',
  parts: [],
  pipeline: ModelPipeline.textGeneration,
  tags: [],
  languages: [],
  supportedFileFormat: [],
};

// Web search: Apple Intelligence where it exists, Gemma 4 on Android.
const WEB_MODEL = Platform.OS === 'ios' ? APPLE_INTELLIGENCE : GEMMA_4_E2B;

const CHAT_MODELS: Record<ConversationScene, Model> = {
  chat: LFM3,
  image: QWEN_3_5_800M,
  web: WEB_MODEL,
};

const VOICE_AND_SEARCH_MODELS = [
  SUPERTONIC,
  WHISPER,
  SILERO_VAD,
  EMBEDDING_GEMMA,
];

const DEMO_MODELS = [
  LFM3,
  QWEN_3_5_800M,
  WEB_MODEL,
  ...VOICE_AND_SEARCH_MODELS,
];

const DEMO_MODEL_IDS = DEMO_MODELS.map(model => model.id);

export const isDemoModelId = (id: number): boolean =>
  DEMO_MODEL_IDS.includes(id);

/** The conversation each scene opens on (models / voice sit on top of chat). */
const sceneConversation = (scene: DemoScene): ConversationScene =>
  scene === 'models' || scene === 'voice' ? 'chat' : scene;

// --- State -------------------------------------------------------------------

const DEMO_STORAGE_KEY = 'demo_mode';
const ANDROID_LAUNCH_FILE = 'demo-launch.json';
// Written once the scene is on screen; screenshots/capture.py waits for it.
const READY_FILE = 'demo-ready';

// The options of the running demo, for the canned reply's language.
let options: DemoOptions | undefined;

export const demoCannedReply = (): string =>
  demoFixtures(options?.language ?? 'en').cannedReply;

const isAppLanguage = (value: unknown): value is AppLanguage =>
  APP_LANGUAGES.includes(value as AppLanguage);

const parseOptions = (raw: {
  scene?: unknown;
  locale?: unknown;
}): DemoOptions | undefined => {
  if (!isDemoScene(raw.scene)) {
    return undefined;
  }
  // "fr-FR" → "fr"
  const language =
    typeof raw.locale === 'string' ? raw.locale.split(/[-_]/)[0] : undefined;

  return {
    scene: raw.scene,
    language: isAppLanguage(language) ? language : 'en',
  };
};

const readLaunchArguments = async (): Promise<DemoOptions | undefined> => {
  if (Platform.OS === 'ios') {
    return parseOptions({
      scene: Settings.get('demoScene'),
      locale: Settings.get('demoLocale'),
    });
  }

  const uri = `${documentDirectory ?? ''}${ANDROID_LAUNCH_FILE}`;

  if (!(await getInfoAsync(uri)).exists) {
    return undefined;
  }

  try {
    const extras = JSON.parse(await readAsStringAsync(uri)) as Record<
      string,
      unknown
    >;
    return parseOptions({ scene: extras.demoScene, locale: extras.demoLocale });
  } finally {
    // One launch's arguments: a plain relaunch must not re-seed.
    await deleteAsync(uri, { idempotent: true });
  }
};

const readPersistedOptions = (): DemoOptions | undefined => {
  try {
    const raw = getStorage().getItemSync(DEMO_STORAGE_KEY);
    return raw ? parseOptions(JSON.parse(raw)) : undefined;
  } catch {
    return undefined;
  }
};

const readyFileUri = (): string => `${documentDirectory ?? ''}${READY_FILE}`;

const writeReadyFile = (): void => {
  writeAsStringAsync(readyFileUri(), new Date().toISOString()).catch(error =>
    log('demo mode: writing the ready file failed', error),
  );
};

// --- Seeding -----------------------------------------------------------------

const writeDemoPhoto = async (): Promise<void> => {
  const path = resolveMessageDocumentPath(DEMO_PHOTO_NAME);
  const dir = path.slice(0, path.lastIndexOf('/'));

  if (!(await getInfoAsync(toFileUri(dir))).exists) {
    await makeDirectoryAsync(toFileUri(dir), { intermediates: true });
  }

  await writeAsStringAsync(toFileUri(path), DEMO_PHOTO_BASE64, {
    encoding: EncodingType.Base64,
  });
};

const sqliteTimestamp = (date: Date): string =>
  date.toISOString().slice(0, 19).replace('T', ' ');

const minutesAgo = (minutes: number): string =>
  sqliteTimestamp(new Date(Date.now() - minutes * 60_000));

const storedContent = (message: DemoMessage): string =>
  message.thinking
    ? `<think>${message.thinking}</think>\n\n${message.content}`
    : message.content;

// Replaces every conversation on the simulator with the fixtures of
// `language`, so the list shows only those. Returns each scene's conversation.
const seedConversations = async (
  language: AppLanguage,
): Promise<Record<ConversationScene, number>> => {
  const fixtures = demoFixtures(language);
  const db = getDatabase();
  const ids = {} as Record<ConversationScene, number>;

  await db.transaction(async tx => {
    // Fake models of the first demo version; cascades to their conversations.
    await tx.execute('DELETE FROM models WHERE id IN (990001, 990002)');

    await tx.execute('DELETE FROM conversations');

    const insertConversation = async (
      title: string,
      lastUsed: string,
      modelId: number,
    ) => {
      const result = await tx.execute(
        'INSERT INTO conversations (title, model_id, last_used) VALUES (?, ?, ?)',
        [title, modelId, lastUsed],
      );
      return result.insertId!;
    };

    // Oldest first, so the sidebar lists the scenes on top.
    for (const { title, daysAgo } of [...fixtures.history].reverse()) {
      const at = minutesAgo(daysAgo * 24 * 60);
      const id = await insertConversation(title, at, LFM3.id);
      await tx.execute(
        `INSERT INTO messages (conversation_id, role, content, timestamp) VALUES (?, 'user', ?, ?)`,
        [id, title, at],
      );
    }

    for (const [index, scene] of [...CONVERSATION_SCENES].reverse().entries()) {
      const { title, messages } = fixtures.scenes[scene];
      const at = minutesAgo((CONVERSATION_SCENES.length - index) * 7);
      const id = await insertConversation(title, at, CHAT_MODELS[scene].id);
      ids[scene] = id;

      for (const message of messages) {
        await tx.execute(
          `INSERT INTO messages
            (conversation_id, role, content, tokens_per_second, time_to_first_token, web_search_ms, documents_path, web_sources, timestamp)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [
            id,
            message.role,
            storedContent(message),
            message.tokensPerSecond ?? null,
            message.timeToFirstToken ?? null,
            message.webSearchMs ?? null,
            JSON.stringify(message.image ? [DEMO_PHOTO_NAME] : []),
            JSON.stringify(message.webSources ?? []),
            at,
          ],
        );
      }
    }
  });

  return ids;
};

/**
 * Run during app init, after the database and app state are ready and before
 * onboarding is decided. With demo launch arguments, (re)seeds the demo data
 * and opens the requested scene; without them, keeps a previously seeded demo
 * running (so a plain relaunch doesn't try to load the fake models).
 */
export async function activateDemoModeIfRequested(): Promise<void> {
  if (!isEmulatorSync()) {
    return;
  }

  let requested: DemoOptions | undefined;
  try {
    requested = await readLaunchArguments();
  } catch (error) {
    log('demo mode: reading launch arguments failed', error);
  }

  if (!requested) {
    options = readPersistedOptions();
    setDemoState(options?.scene);
    return;
  }

  options = requested;
  getStorage().setItemSync(
    DEMO_STORAGE_KEY,
    JSON.stringify({
      scene: requested.scene,
      locale: requested.language,
    }),
  );

  setLanguagePreference(requested.language);

  for (const model of DEMO_MODELS) {
    await insertModel(model);
  }

  await writeDemoPhoto();
  const ids = await seedConversations(requested.language);
  const conversation = sceneConversation(requested.scene);

  await setAppState({
    modelIdInUse: CHAT_MODELS[conversation].id,
    conversationIdInUse: ids[conversation],
    ttsModelIdInUse: SUPERTONIC.id,
    sttModelIdInUse: WHISPER.id,
    vadModelIdInUse: SILERO_VAD.id,
    embeddingModelIdInUse: EMBEDDING_GEMMA.id,
  });

  await deleteAsync(readyFileUri(), { idempotent: true });
  setDemoState(requested.scene, { openRoute: true, onReady: writeReadyFile });

  log('demo mode on', requested);
}
