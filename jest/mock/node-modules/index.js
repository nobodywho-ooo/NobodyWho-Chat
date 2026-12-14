// @sentry/react-native ships ESM that the RN jest preset does not transform, so
// stub the bits the app uses (captureException, wrap, init, NavigationContainer...).
jest.mock('@sentry/react-native', () => {
  const mockReact = require('react');
  return {
    init: jest.fn(),
    wrap: component => component,
    captureException: jest.fn(),
    captureMessage: jest.fn(),
    setTag: jest.fn(),
    appLoaded: jest.fn(),
    mobileReplayIntegration: jest.fn(),
    reactNavigationIntegration: jest.fn(),
    NavigationContainer: ({ children }) =>
      mockReact.createElement(mockReact.Fragment, null, children),
  };
});

jest.mock('@react-native-menu/menu', () => {
  const mockReact = require('react');
  return {
    MenuView: ({ children }) =>
      mockReact.createElement(mockReact.Fragment, null, children),
  };
});

// The real iOS entry reads a TurboModule's constants at import time.
jest.mock('@callstack/liquid-glass', () => ({
  isLiquidGlassSupported: false,
  LiquidGlassView: 'LiquidGlassView',
}));

jest.mock('react-native-haptic-feedback', () => {
  return {
    trigger: jest.fn(),
  };
});

export const mockGetTotalMemory = jest.fn(() => Promise.resolve(8 * 1024 ** 3));

jest.mock('react-native-device-info', () => ({
  getVersion: jest.fn(() => '1.0.0'),
  getBuildNumber: jest.fn(() => '1'),
  getTotalMemory: () => mockGetTotalMemory(),
}));

// Legacy function API used by the file helpers (modelFiles, messageDocuments).
// documentDirectory is a file:// URI with a trailing slash, matching real expo.
jest.mock('expo-file-system/legacy', () => ({
  getInfoAsync: jest.fn(async () => ({ exists: false })),
  deleteAsync: jest.fn(),
  copyAsync: jest.fn(),
  makeDirectoryAsync: jest.fn(),
  documentDirectory: 'file:///mock-documents/',
  cacheDirectory: 'file:///mock-cache/',
}));

// New class API used by the model download service (File/Directory/Paths).
jest.mock('expo-file-system', () => {
  // Join path segments with single slashes at the boundaries, preserving the
  // scheme's leading `file:///` (don't collapse it).
  const join = segs =>
    segs
      .map(s => (typeof s === 'string' ? s : s && s.uri ? s.uri : ''))
      .filter(Boolean)
      .reduce((acc, part) =>
        acc ? `${acc.replace(/\/+$/, '')}/${part.replace(/^\/+/, '')}` : part,
      );
  // The trailing path segment of a joined uri (its file/dir name).
  const basename = uri => uri.replace(/\/+$/, '').split('/').pop() ?? '';
  class File {
    constructor(...segs) {
      this.uri = join(segs);
    }
    // A constructed File for a model part is treated as present by default;
    // flip File.mockExists to false to exercise the missing-file path.
    get exists() {
      return File.mockExists;
    }
    get name() {
      return basename(this.uri);
    }
    delete() {}
    write() {}
    open() {
      return {
        readBytes: () => Promise.resolve({ length: 0 }),
        writeBytes: () => Promise.resolve(),
        close: () => {},
      };
    }
  }
  File.mockExists = true;
  File.downloadFileAsync = jest.fn(
    async (_url, dest) => new File(dest && dest.uri ? dest.uri : ''),
  );
  class Directory {
    constructor(...segs) {
      this.uri = join(segs);
    }
    // Present by default; flip Directory.mockExists to false to exercise the
    // missing-folder path. Directory.mockEntries is what list() returns.
    get exists() {
      return Directory.mockExists;
    }
    get name() {
      return basename(this.uri);
    }
    create() {}
    delete() {}
    list() {
      return Directory.mockEntries;
    }
  }
  Directory.mockExists = true;
  Directory.mockEntries = [];
  const Paths = {
    document: { uri: 'file:///mock-documents/' },
    cache: { uri: 'file:///mock-cache/' },
    // Free space the pre-download disk-space check reads. Plenty by default;
    // assign to it in a test to exercise the not-enough-space path.
    availableDiskSpace: 64 * 1024 ** 3,
  };
  const FileMode = {
    ReadWrite: 'rw',
    ReadOnly: 'r',
    WriteOnly: 'w',
    Append: 'wa',
    Truncate: 'wt',
  };
  return { File, Directory, Paths, FileMode };
});

export const mockLaunchImageLibraryAsync = jest.fn();
export const mockGetDocumentAsync = jest.fn();
export const mockImageSaveAsync = jest.fn();

jest.mock('expo-image-picker', () => ({
  launchImageLibraryAsync: opts => mockLaunchImageLibraryAsync(opts),
}));

jest.mock('expo-keep-awake', () => ({
  activateKeepAwakeAsync: jest.fn(() => Promise.resolve()),
  deactivateKeepAwake: jest.fn(() => Promise.resolve()),
  useKeepAwake: jest.fn(),
}));

jest.mock('expo-document-picker', () => ({
  getDocumentAsync: opts => mockGetDocumentAsync(opts),
}));

jest.mock('expo-image-manipulator', () => ({
  SaveFormat: { PNG: 'png', JPEG: 'jpeg' },
  ImageManipulator: {
    manipulate: () => {
      const context = {
        resize: () => context,
        renderAsync: async () => ({
          saveAsync: opts => mockImageSaveAsync(opts),
        }),
      };
      return context;
    },
  },
}));

jest.mock('expo-blur', () => {
  const mockReact = require('react');
  return {
    BlurView: ({ children }) =>
      mockReact.createElement(mockReact.Fragment, null, children),
    BlurTargetView: ({ children }) =>
      mockReact.createElement(mockReact.Fragment, null, children),
  };
});

jest.mock('@react-native-masked-view/masked-view', () => {
  const mockReact = require('react');
  return {
    __esModule: true,
    default: ({ children }) =>
      mockReact.createElement(mockReact.Fragment, null, children),
  };
});

jest.mock('expo-camera', () => {
  const React = require('react');
  return {
    CameraView: React.forwardRef(() => null),
    useCameraPermissions: () => [
      { granted: true, canAskAgain: true },
      jest.fn(),
    ],
  };
});

// Stateful stand-in for expo-audio: useAudioPlayer holds a stable player whose
// play()/pause() flip a piece of React state, and useAudioPlayerStatus reflects
// it. Both hooks run in the same component, so toggling drives a real re-render
// and tests can assert on the play/pause button flipping.
jest.mock('expo-audio', () => {
  const mockReact = require('react');
  return {
    useAudioPlayer: () => {
      const [playing, setPlaying] = mockReact.useState(false);
      const ref = mockReact.useRef(null);
      if (!ref.current) {
        ref.current = {
          play: () => setPlaying(true),
          pause: () => setPlaying(false),
          replace: jest.fn(),
          seekTo: jest.fn(),
        };
      }
      ref.current.playing = playing;
      return ref.current;
    },
    useAudioPlayerStatus: player => ({
      playing: player.playing,
      didJustFinish: false,
    }),
    // Dictation capture: a stable stream whose start/stop are no-ops under Jest
    // (no native microphone), plus the permission/session helpers the STT hook
    // calls. useAudioStream never emits buffers here, so transcription stays inert.
    useAudioStream: () => {
      const ref = mockReact.useRef(null);
      if (!ref.current) {
        ref.current = {
          stream: {
            start: jest.fn().mockResolvedValue(undefined),
            stop: jest.fn(),
          },
          isStreaming: false,
        };
      }
      return ref.current;
    },
    requestRecordingPermissionsAsync: jest
      .fn()
      .mockResolvedValue({ granted: true, canAskAgain: true }),
    setAudioModeAsync: jest.fn().mockResolvedValue(undefined),
  };
});

// react-native-gesture-handler's native module isn't available under Jest, and
// the real entrypoint calls TurboModuleRegistry.getEnforcing on import. Stub the
// pieces the modals and the chat tab bar use: the gesture hooks (each returns
// its config as an inert gesture, a composition the list of them), pass-through
// GestureDetector / GestureHandlerRootView wrappers, and the RNGH ScrollView
// (mapped to RN's) that MessageStarters renders.
jest.mock('react-native-gesture-handler', () => {
  const mockReact = require('react');
  return {
    usePanGesture: config => config,
    useLongPressGesture: config => config,
    useSimultaneousGestures: (...gestures) => gestures,
    GestureDetector: ({ children }) =>
      mockReact.createElement(mockReact.Fragment, null, children),
    GestureHandlerRootView: ({ children }) =>
      mockReact.createElement(mockReact.Fragment, null, children),
    ScrollView: require('react-native').ScrollView,
  };
});

// react-native-reanimated needs its worklet runtime, which isn't present under
// Jest. Map Animated.View/Image to plain RN components (so accessibility props
// pass through) and stub the hooks/helpers FullScreenImageModal calls.
jest.mock('react-native-reanimated', () => {
  const ReactNative = require('react-native');
  const chainableAnimation = () => {
    const builder = {
      duration: () => builder,
      delay: () => builder,
      easing: () => builder,
    };
    return builder;
  };
  return {
    __esModule: true,
    default: {
      View: ReactNative.View,
      Image: ReactNative.Image,
      // The animated wrapper adds nothing renderable: render the component as is.
      createAnimatedComponent: Component => Component,
    },
    // One value per component, kept across renders like the real hook.
    useSharedValue: initial =>
      require('react').useState(() => ({
        value: initial,
        get() {
          return this.value;
        },
        set(next) {
          this.value = next;
        },
      }))[0],
    useAnimatedStyle: () => ({}),
    useAnimatedReaction: () => {},
    withTiming: value => value,
    withSpring: value => value,
    withRepeat: animation => animation,
    withSequence: (...animations) => animations[animations.length - 1],
    withDelay: (_delay, animation) => animation,
    cancelAnimation: () => {},
    Easing: {
      linear: t => t,
      ease: t => t,
      in: easing => easing,
      out: easing => easing,
      inOut: easing => easing,
      quad: t => t,
      cubic: t => t,
      bezier: () => t => t,
    },
    // Layout animation builders: chainable no-ops (web search trace).
    FadeIn: chainableAnimation(),
    FadeOut: chainableAnimation(),
    FadeInDown: chainableAnimation(),
    SlideInDown: chainableAnimation(),
    LinearTransition: chainableAnimation(),
    ZoomIn: chainableAnimation(),
    ZoomOut: chainableAnimation(),
    interpolate: value => value,
    interpolateColor: (_value, _input, output) =>
      Array.isArray(output) ? output[0] : output,
    runOnJS: fn => fn,
    // Voice glow and ShimmerText: no worklet runtime under Jest, so the frame
    // loop is a no-op handle. Reduced motion is a jest.fn so a test can turn it
    // on.
    useFrameCallback: () => ({ setActive: jest.fn() }),
    useReducedMotion: jest.fn(() => false),
  };
});

// react-native-worklets ships ESM that Jest can't load, and its native worklet
// runtime is absent. FullScreenImageModal only uses scheduleOnRN to hop a
// gesture callback back to JS, so stub it as a synchronous pass-through.
jest.mock('react-native-worklets', () => ({
  scheduleOnRN: (fn, ...args) => fn(...args),
}));

// The scrape host's WebView: a plain View under Jest, with the ref methods
// useScrapeHost calls.
jest.mock('react-native-webview', () => {
  const React = require('react');
  const { View } = require('react-native');
  const WebView = React.forwardRef((props, ref) => {
    React.useImperativeHandle(ref, () => ({
      injectJavaScript: jest.fn(),
      reload: jest.fn(),
    }));
    return React.createElement(View, { testID: props.testID ?? 'webview' });
  });
  return { __esModule: true, WebView, default: WebView };
});

jest.mock('react-native-enriched-markdown', () => {
  return {
    EnrichedMarkdownText: jest.fn(),
  };
});

jest.mock('react-native-streamdown', () => {
  return {
    StreamdownText: jest.fn(),
  };
});

jest.mock('react-native-linear-gradient', () => ({
  __esModule: true,
  default: 'LinearGradient',
}));

// The imperative scroll the chat screen uses to ride a sent message to the top.
export const mockScrollToEnd = jest.fn();
// Size caches the screen drops when it swaps in another conversation.
export const mockClearCaches = jest.fn();
// The scroll that parks a sent message at the top of the list.
export const mockScrollToIndex = jest.fn();
// The list's own scroll, used to follow an answer as it is written.
export const mockScrollToOffset = jest.fn();
export const mockListScrollToEnd = jest.fn();

// Stand-in for the list's own state signals, kept per signal like the real one:
// tests drive `emitIsAtEnd` to move the list away from (and back to) the end of
// the conversation, and `emitTotalSize` to report content it has just measured.
// The geometry fields (`data`, `scroll`, `scrollLength`, `rows`) are what the chat
// screen reads to tell whether the newest message is on screen; `rows` holds
// each row's measured { top, size }, and is empty until a test lays some out.
export const mockListState = {
  isAtEnd: true,
  /** @type {unknown[]} */
  data: [],
  scroll: 0,
  scrollLength: 0,
  /** @type {{ top: number, size: number }[]} */
  rows: [],
  positionAtIndex: index => mockListState.rows[index]?.top,
  sizeAtIndex: index => mockListState.rows[index]?.size,
  listeners: new Map(),
  listen(type, callback) {
    const forType = mockListState.listeners.get(type) ?? new Set();
    forType.add(callback);
    mockListState.listeners.set(type, forType);
    return () => forType.delete(callback);
  },
  emit(type, value) {
    const forType = mockListState.listeners.get(type);
    forType?.forEach(callback => callback(value));
  },
  emitIsAtEnd(value) {
    mockListState.isAtEnd = value;
    mockListState.emit('isAtEnd', value);
  },
  emitTotalSize(value) {
    mockListState.emit('totalSize', value);
  },
  reset() {
    mockListState.isAtEnd = true;
    mockListState.data = [];
    mockListState.scroll = 0;
    mockListState.scrollLength = 0;
    mockListState.rows = [];
    mockListState.listeners.clear();
  },
};

// legend-list virtualizes from measured layout, and Jest reports none, so the
// real list renders an empty scroll view. Back it with RN's FlatList and hang
// the legend-only props on a wrapper element so tests can assert on the
// anchoring without a layout pass.
// react-native-keyboard-controller's native module isn't available under Jest,
// and the stand-in it ships is ESM the RN preset does not transform. The app
// only mounts the provider and the sticky view, so pass both through.
// Sending a message puts the keyboard away; tests assert on this.
export const mockKeyboardDismiss = jest.fn().mockResolvedValue(undefined);

// KeyboardEvents listeners, so a test can play the keyboard moving:
// `mockEmitKeyboardEvent('keyboardWillShow')`.
export const mockKeyboardListeners = new Map();
export const mockEmitKeyboardEvent = name =>
  mockKeyboardListeners.get(name)?.forEach(listener => listener({}));

jest.mock('react-native-keyboard-controller', () => {
  const mockReact = require('react');
  const { View } = require('react-native');
  return {
    KeyboardProvider: ({ children }) =>
      mockReact.createElement(mockReact.Fragment, null, children),
    KeyboardStickyView: ({ children, style }) =>
      mockReact.createElement(View, { style }, children),
    KeyboardController: {
      dismiss: () => mockKeyboardDismiss(),
      state: () => ({ height: 0 }),
    },
    KeyboardEvents: {
      addListener: (name, listener) => {
        const forName = mockKeyboardListeners.get(name) ?? new Set();
        forName.add(listener);
        mockKeyboardListeners.set(name, forName);
        return { remove: () => forName.delete(listener) };
      },
    },
  };
});

jest.mock('@legendapp/list/keyboard', () => {
  const mockReact = require('react');
  const { ScrollView } = require('react-native');
  const composerInset = {
    contentInsetEndAdjustment: { value: 0 },
    onComposerLayout: () => {},
  };
  const scrollToEndApi = {
    // A reanimated shared value in the real library, so it carries `set`.
    freeze: { value: false, set: () => {} },
    scrollMessageToEnd: options => mockScrollToEnd(options),
  };
  const listApi = {
    clearCaches: options => mockClearCaches(options),
    getState: () => mockListState,
    scrollToIndex: params => {
      mockScrollToIndex(params);
      return Promise.resolve();
    },
    scrollToOffset: params => {
      mockScrollToOffset(params);
      return Promise.resolve();
    },
    scrollToEnd: params => {
      mockListScrollToEnd(params);
      return Promise.resolve();
    },
  };
  // Renders every row straight into a ScrollView instead of delegating to
  // FlatList. A real FlatList brings RN's VirtualizedList with it, which
  // batches its cell-range updates behind a 50ms timer and setStates from it —
  // landing outside whatever act() scope the test was in and logging "An
  // update to VirtualizedList inside a test was not wrapped in act(...)"
  // whenever the machine is slow enough for the timer to miss. None of these
  // tests assert on windowing; they assert on the rows and on the imperative
  // API above, both of which this renders synchronously and without timers.

  // The real list memoizes every rendered row on (item key, item, extraData)
  // and reads renderItem off a ref, so a fresh renderItem closure on its own
  // never reaches a row that is already on screen. Modelled here too: without
  // it a screen that feeds its rows state from outside the message — an engine
  // that finished loading, which message is playing — passes its tests and
  // still ships rows frozen at their first render.
  const Row = mockReact.memo(
    ({ item, index, renderItem }) =>
      renderItem ? renderItem({ item, index }) : null,
    (prev, next) =>
      prev.item === next.item &&
      prev.index === next.index &&
      prev.extraData === next.extraData,
  );

  const LegendList = mockReact.forwardRef((props, ref) => {
    const {
      anchoredEndSpace,
      applyWorkaroundForContentInsetHitTestBug,
      contentInsetEndAdjustment,
      data,
      estimatedItemSize,
      extraData,
      freeze,
      keyboardLiftBehavior,
      keyboardOffset,
      keyExtractor,
      ListEmptyComponent,
      maintainVisibleContentPosition,
      recycleItems,
      renderItem,
      ...rest
    } = props;
    mockReact.useImperativeHandle(ref, () => listApi, []);

    const rows = data ?? [];
    const children =
      rows.length === 0
        ? ListEmptyComponent
          ? mockReact.createElement(ListEmptyComponent)
          : null
        : rows.map((item, index) =>
            mockReact.createElement(Row, {
              key: keyExtractor ? keyExtractor(item, index) : index,
              item,
              index,
              extraData,
              renderItem,
            }),
          );

    return mockReact.createElement(
      'LegendList',
      { anchoredEndSpace, maintainVisibleContentPosition },
      mockReact.createElement(ScrollView, rest, children),
    );
  });
  return {
    KeyboardAwareLegendList: LegendList,
    // Both hooks hand back stable values in the real library; keep that here,
    // or every consumer effect that depends on them re-runs each render.
    useKeyboardChatComposerInset: () => composerInset,
    useKeyboardScrollToEnd: () => scrollToEndApi,
  };
});

// The async "load a chat model" step. AiService reaches it through
// Model.load; tests stage the Chat instance it should produce.
export const mockFromPath = jest.fn();
// The options handed to `new Chat({ model, ... })` after that load — the chat's
// own settings (systemPrompt, contextSize, tools, templateVariables), which are
// no longer part of the load call.
export const mockChatConstruct = jest.fn();
export const mockTtsLoad = jest.fn();
export const mockSttConstruct = jest.fn();
export const mockVadLoad = jest.fn();
export const mockDownloadModel = jest.fn(() =>
  Promise.resolve('file://downloaded.gguf'),
);

jest.mock('react-native-nobodywho', () => {
  // Lightweight stand-in for the multimodal Prompt: records its parts so tests
  // can assert what was sent without the native FFI.
  class Prompt {
    constructor(parts) {
      this.parts = parts;
    }
    static Text(content) {
      return { kind: 'text', content };
    }
    static Image(path) {
      return { kind: 'image', path };
    }
    static Audio(path) {
      return { kind: 'audio', path };
    }
  }
  // Records its options so a test can assert how a tool was defined, without
  // the native polling loop the real Tool starts in its constructor.
  class Tool {
    constructor(opts) {
      this.opts = opts;
    }
  }
  // Stand-in for the Whisper SpeechToText wrapper: records the SpeechToText.load
  // options (via mockSttConstruct) and returns an instance that yields an empty
  // transcription, so createStt and useSttTranscription run without the native
  // ONNX runtime. Instance methods are jest.fns so tests can assert
  // destroy/transcribe were called; each load resolves a fresh instance.
  const makeSttInstance = () => ({
    transcribeFile: jest.fn(() => ({
      completed: () => Promise.resolve(''),
    })),
    transcribePcm: jest.fn(() => ({
      completed: () => Promise.resolve(''),
    })),
    destroy: jest.fn(),
  });
  // Stand-in for the Silero voice activity detector: records the load options
  // (via mockVadLoad) and returns an instance whose push() reports whatever a
  // test queued on `instance.mockEvents`, defaulting to Silence, so the capture
  // hooks run without the native ONNX runtime.
  const makeVadInstance = () => {
    const instance = {
      mockEvents: [],
      push: jest.fn(() => instance.mockEvents.shift() ?? 3),
      finish: jest.fn(() => []),
      segment: jest.fn(() => []),
      destroy: jest.fn(),
    };
    return instance;
  };
  // AiService loads a chat in two steps so it can read the model's trained
  // context length before sizing the chat: Model.load, then `new Chat`. The
  // async step stays mockFromPath (tests stage resolution order and failures
  // there); the constructor is synchronous and hands back whatever that step
  // produced, recording its own options separately.
  class Chat {
    constructor(opts) {
      const { model, ...chatOpts } = opts;
      mockChatConstruct(chatOpts);
      return model.instance;
    }
  }
  const Model = {
    // Overridable per test: the context length the weights report.
    mockMaxCtx: 32768,
    load: async opts => ({
      instance: await mockFromPath(opts),
      maxCtx: Model.mockMaxCtx,
      destroy: jest.fn(),
    }),
  };
  return {
    Chat,
    Model,
    TextToSpeech: { load: opts => mockTtsLoad(opts) },
    SpeechToText: {
      load: async opts => {
        mockSttConstruct(opts);
        return makeSttInstance();
      },
    },
    VoiceActivityDetection: {
      load: async opts => {
        mockVadLoad(opts);
        return makeVadInstance();
      },
    },
    // Mirrors the generated enum's ordinals.
    VoiceActivityDetectionEvent: {
      Speech: 0,
      SpeechStarted: 1,
      SpeechEnded: 2,
      Silence: 3,
    },
    Encoder: { create: jest.fn(), fromPath: jest.fn() },
    CrossEncoder: { create: jest.fn(), fromPath: jest.fn() },
    SamplerPresets: {
      default: jest.fn(() => ({ preset: 'default' })),
      temperature: jest.fn(temperature => ({
        preset: 'temperature',
        temperature,
      })),
    },
    Prompt,
    Tool,
    downloadModel: opts => mockDownloadModel(opts),
    ChatMessage: jest.fn(),
    Role: {
      User: 0,
      Assistant: 1,
      System: 2,
      Tool: 3,
    },
  };
});

export const mockUseSafeAreaInsets = jest.fn(() => ({
  top: 0,
  right: 0,
  bottom: 0,
  left: 0,
}));

jest.mock('react-native-safe-area-context', () => {
  return {
    useSafeAreaInsets: () => mockUseSafeAreaInsets(),
    SafeAreaView: 'SafeAreaView',
  };
});

export const mockGetHinge = jest.fn(() => null);

jest.mock('expo-hinge', () => ({
  getHinge: () => mockGetHinge(),
  addHingeListener: () => ({ remove: () => {} }),
}));

export const mockUseVerticalBarEdgeIOS = jest.fn(() => null);

jest.mock('expo-status-bar', () => ({
  StatusBar: 'StatusBar',
  useVerticalBarEdgeIOS: () => mockUseVerticalBarEdgeIOS(),
}));

jest.mock('react-native-localize', () => ({
  getLocales: () => [
    {
      countryCode: 'US',
      languageTag: 'en-US',
      languageCode: 'en',
      isRTL: false,
    },
  ],
  findBestLanguageTag: tags =>
    tags.includes('en') ? { languageTag: 'en', isRTL: false } : undefined,
}));

jest.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: key => key,
    i18n: { changeLanguage: jest.fn() },
  }),
  initReactI18next: { type: '3rdParty', init: jest.fn() },
}));

jest.mock('@op-engineering/op-sqlite', () => {
  const mockDb = {
    execute: jest.fn().mockResolvedValue({ rows: [] }),
    executeSync: jest.fn().mockReturnValue({ rows: [] }),
    executeBatch: jest.fn().mockResolvedValue({}),
    reactiveExecute: jest.fn().mockReturnValue(jest.fn()),
    flushPendingReactiveQueries: jest.fn().mockResolvedValue(undefined),
    transaction: jest.fn(async fn => fn({ execute: mockDb.execute })),
    close: jest.fn(),
  };
  return {
    open: jest.fn().mockReturnValue(mockDb),
    Storage: jest.fn().mockReturnValue({
      getItem: jest.fn().mockReturnValue(jest.fn()),
      setItem: jest.fn().mockReturnValue(jest.fn()),
      getItemSync: jest.fn().mockReturnValue(undefined),
      setItemSync: jest.fn(),
      removeItemSync: jest.fn(),
    }),
  };
});

export const mockNavigate = jest.fn();
export const mockGoBack = jest.fn();
export const mockSetOptions = jest.fn();
export const mockUseLocalSearchParams = jest.fn(() => ({}));
export const mockRouter = {
  navigate: jest.fn(),
  push: jest.fn(),
  replace: jest.fn(),
  back: jest.fn(),
  canGoBack: jest.fn(() => true),
};

// Stack.Toolbar parts render as host elements (StackToolbar,
// StackToolbarButton, …) carrying their props, so tests can find a header item
// and press it. A string child (the item's label) moves to a `label` prop.
jest.mock('expo-router', () => {
  const mockReact = require('react');
  const host = name => {
    const Component = ({ children, ...props }) =>
      typeof children === 'string'
        ? mockReact.createElement(name, { ...props, label: children })
        : mockReact.createElement(name, props, children);
    Component.displayName = name;
    return Component;
  };
  const Toolbar = Object.assign(host('StackToolbar'), {
    Button: host('StackToolbarButton'),
    Menu: host('StackToolbarMenu'),
    MenuAction: host('StackToolbarMenuAction'),
    View: host('StackToolbarView'),
    Label: host('StackToolbarLabel'),
    Icon: host('StackToolbarIcon'),
    Badge: host('StackToolbarBadge'),
    Spacer: host('StackToolbarSpacer'),
  });
  return {
    Stack: Object.assign(host('Stack'), {
      Screen: host('StackScreen'),
      Toolbar,
    }),
    router: mockRouter,
    useRouter: () => mockRouter,
    useNavigation: () => ({
      navigate: mockNavigate,
      goBack: mockGoBack,
      setOptions: mockSetOptions,
    }),
    useLocalSearchParams: () => mockUseLocalSearchParams(),
    useIsFocused: () => true,
    usePathname: () => '/',
    usePreventRemove: jest.fn(),
  };
});

jest.mock('expo-router/react-navigation', () => ({
  useHeaderHeight: () => 0,
}));

// Outside a tabs navigator: no tab bar height, so screens fall back to the
// bottom safe area.
jest.mock('expo-router/tabs', () => {
  const mockReact = require('react');
  return {
    BottomTabBarHeightContext: mockReact.createContext(undefined),
    BottomTabBarHeightCallbackContext: mockReact.createContext(undefined),
  };
});

jest.mock('expo-router/drawer', () => ({
  useDrawerStatus: () => 'open',
  useDrawerProgress: () => ({ value: 1 }),
}));

jest.mock('expo-symbols', () => ({ SymbolView: 'SymbolView' }));

// @expo/ui SwiftUI views as host elements named after the component. Slot-like
// props (Section header/footer, Label icon) render as named children, like the
// native Slot views, so their text stays queryable. Button keeps onPress, so
// fireEvent.press on anything inside a row reaches it. Controls keep their
// callbacks (onIsOnChange, onValueChange, onSelectionChange…) for fireEvent.
jest.mock('@expo/ui/swift-ui', () => {
  const mockReact = require('react');
  const slot = (name, node) =>
    node ? mockReact.createElement(name, null, node) : null;
  const view =
    name =>
    ({ children, ...props }) =>
      mockReact.createElement(name, props, children);
  return {
    Host: view('Host'),
    Form: view('Form'),
    List: view('List'),
    HStack: view('HStack'),
    VStack: view('VStack'),
    Spacer: view('Spacer'),
    Text: view('Text'),
    Image: view('SwiftUIImage'),
    Button: view('SwiftUIButton'),
    Toggle: view('Toggle'),
    Slider: view('SwiftUISlider'),
    Stepper: view('Stepper'),
    TextField: view('SwiftUITextField'),
    Picker: view('Picker'),
    LabeledContent: view('LabeledContent'),
    ProgressView: view('ProgressView'),
    useNativeState: initialValue => {
      const [state] = mockReact.useState(() => ({ value: initialValue }));
      return state;
    },
    Section: ({ header, footer, children, ...props }) =>
      mockReact.createElement(
        'Section',
        props,
        slot('SectionHeader', header),
        slot('SectionFooter', footer),
        children,
      ),
    Label: ({ icon, children, ...props }) =>
      mockReact.createElement(
        'Label',
        props,
        slot('LabelIcon', icon),
        children,
      ),
  };
});

// Every modifier is a plain { modifier, args } record.
jest.mock(
  '@expo/ui/swift-ui/modifiers',
  () =>
    new Proxy(
      { __esModule: true },
      {
        get: (target, name) =>
          name in target
            ? target[name]
            : (...args) => ({ modifier: name, args }),
      },
    ),
);

// The native sheet as a host element, mounted only while open (its `lazy`
// behaviour). Tests close it through its props: onIndexChange(0) is a drag
// down or a scrim tap.
jest.mock('@swmansion/react-native-bottom-sheet', () => {
  const mockReact = require('react');
  const sheet =
    name =>
    ({ index, children, surface: _surface, ...props }) =>
      index > 0
        ? mockReact.createElement(name, { index, ...props }, children)
        : null;
  return {
    ModalBottomSheet: sheet('ModalBottomSheet'),
    BottomSheet: sheet('BottomSheet'),
    BottomSheetProvider: ({ children }) => children,
  };
});
