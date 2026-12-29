import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  useAudioPlayer,
  useAudioPlayerStatus,
  useAudioStream,
} from 'expo-audio';
import { File, Paths } from 'expo-file-system';
import {
  acquireRecordingMode,
  applyThinking,
  applyToolCalling,
  cleanTranscript,
  computeGenerationMetrics,
  concatPcm,
  createThinkOpenWriter,
  hasMessageContent,
  log,
  MAX_RECORDING_MS,
  requestMicrophonePermission,
  stripThinkingBlocks,
  synthesizeSpeech,
  wavToEnvelope,
} from 'helpers';
import { useAppState, useSpeechService } from 'hooks';
import { ModelSlot, ToolInvocation } from 'types';
import { DEFAULT_ASSISTANT_CONFIG, getAppState } from 'database';
import { insertConversation, insertMessage } from 'repositories';
import {
  AiModelState,
  chatEngineErrorKind,
  chatFailureMessage,
  type ChatTokenStream,
  notifyConversationSync,
  settleConversationDigest,
  subscribeToolInvocations,
  useAiService,
  VAD_SAMPLE_RATE,
  type VoiceSlot,
} from 'services';

import { VoiceLevelsController } from './useVoiceLevels';

// Whisper works at 16 kHz; the engine resamples internally, so requesting the
// target rate up front just keeps captured buffers small. Mirrors
// useSttTranscription (the input-bar dictation path).
const TARGET_SAMPLE_RATE = 16000;

const PLAYBACK_FILE = 'voice-assistant-playback.wav';

type SettledUnloaded = Readonly<Partial<Record<VoiceSlot, number | undefined>>>;

const NOTHING_SETTLED: SettledUnloaded = {};

const forgetSlot = (
  settled: SettledUnloaded,
  slot: VoiceSlot,
): SettledUnloaded => {
  if (!(slot in settled)) {
    return settled;
  }

  const next = { ...settled };
  delete next[slot];

  return next;
};

// The phases of one hands-free turn, in the order they run.
export type VoiceStatus =
  | 'unavailable' // one of the four models isn't loaded — nothing to do
  | 'idle' // ready; waiting for the user to tap
  | 'listening' // microphone open, capturing the question
  | 'transcribing' // Whisper turning the capture into text
  | 'thinking' // the chat model generating an answer
  | 'synthesizing' // TTS turning the finished answer into audio
  | 'speaking' // the answer playing back through TTS
  | 'error'; // last turn failed; tapping tries again

export interface VoiceAssistantStatus {
  isChatReady: boolean;
  isSttReady: boolean;
  isTtsReady: boolean;
  isVadReady: boolean;
  isLoading: boolean;
}

export interface VoiceConversation {
  status: VoiceStatus;
  voiceAssistantStatus: VoiceAssistantStatus;
  isBusy: boolean;
  hasAnswered: boolean;
  toggle: () => void;
}

interface UseVoiceConversationOptions {
  /** The glow's drivers, to feed from the mic and the answer playback. */
  voiceLevels: VoiceLevelsController;
  /** Whether the screen is on-stage (drawer open); false stops everything. */
  active: boolean;
  /** Called when microphone permission is refused, so the screen can prompt. */
  onPermissionDenied?: () => void;
}

/**
 * Runs one hands-free turn end to end — capture the question on the microphone
 * until the voice detection model hears the user stop talking, transcribe it
 * with the loaded STT model, answer it with the loaded chat model, and speak the
 * answer with the loaded TTS model — driving the glow through each phase.
 * Reuses the shared chat instance (so the assistant keeps the current
 * conversation's context) and persists each completed turn to that
 * conversation — creating one if this is the first turn — so it also shows up
 * in the chat screen (see notifyConversationSync).
 */
export const useVoiceConversation = ({
  voiceLevels,
  active,
  onPermissionDenied,
}: UseVoiceConversationOptions): VoiceConversation => {
  const { t } = useTranslation();
  const {
    slots,
    chatState,
    chatCanThink,
    chatThinkOpen,
    sttState,
    ttsState,
    vadState,
    ensureVoiceEngine,
  } = useAiService();
  const chat = slots.chat.ref;
  const { borrow: borrowStt } = slots.stt;
  const { borrow: borrowTts } = slots.tts;

  // stopAll is defined below but has to be reachable from the preempt callback.
  // Kept in a ref so the speech service never has to be re-armed.
  const stopAllRef = useRef<() => void>(() => undefined);

  // The fourth model the screen needs: it is what notices the user has stopped
  // talking, which is how a turn ends here. Without it nothing would close the
  // microphone, so `isReady` below requires it like the other three. The
  // detector is shared with the input bar's dictation; if that takes it, this
  // turn can no longer end itself, so give the microphone up rather than listen
  // forever.
  const speechService = useSpeechService({
    onPreempted: () => stopAllRef.current(),
  });

  const { ttsModelIdInUse, sttModelIdInUse, vadModelIdInUse } = useAppState();

  // A selected speech engine that isn't loaded counts as loading until its
  // load has been asked for and has settled.
  const [settledUnloaded, setSettledUnloaded] =
    useState<SettledUnloaded>(NOTHING_SETTLED);
  const requestsInFlight = useRef<Record<VoiceSlot, number>>({
    [ModelSlot.tts]: 0,
    [ModelSlot.stt]: 0,
    [ModelSlot.vad]: 0,
  });
  const visitRef = useRef(0);

  const isEnginePending = (
    slot: VoiceSlot,
    state: AiModelState,
    modelId: number | undefined,
  ) =>
    state === AiModelState.Loading ||
    (state === AiModelState.NotLoaded &&
      modelId !== undefined &&
      settledUnloaded[slot] !== modelId);

  const isLoading =
    chatState === AiModelState.Loading ||
    isEnginePending(ModelSlot.tts, ttsState, ttsModelIdInUse) ||
    isEnginePending(ModelSlot.stt, sttState, sttModelIdInUse) ||
    isEnginePending(ModelSlot.vad, vadState, vadModelIdInUse);

  const voiceAssistantStatus = useMemo<VoiceAssistantStatus>(
    () => ({
      isChatReady: chatState === AiModelState.Ready,
      isSttReady: sttState === AiModelState.Ready,
      isTtsReady: ttsState === AiModelState.Ready,
      isVadReady: speechService.enabled,
      isLoading,
    }),
    [chatState, sttState, ttsState, speechService.enabled, isLoading],
  );

  useEffect(() => {
    if (!active) {
      visitRef.current += 1;
      setSettledUnloaded(NOTHING_SETTLED);
      return;
    }

    const visit = visitRef.current;

    const modelIdFor = (slot: VoiceSlot) => {
      switch (slot) {
        case ModelSlot.tts:
          return ttsModelIdInUse;
        case ModelSlot.stt:
          return sttModelIdInUse;
        case ModelSlot.vad:
          return vadModelIdInUse;
      }
    };

    const request = (slot: VoiceSlot) => {
      const modelId = modelIdFor(slot);
      requestsInFlight.current[slot] += 1;
      setSettledUnloaded(current => forgetSlot(current, slot));

      ensureVoiceEngine(slot).then(loaded => {
        requestsInFlight.current[slot] -= 1;

        if (
          !loaded &&
          requestsInFlight.current[slot] === 0 &&
          visit === visitRef.current
        ) {
          setSettledUnloaded(current => ({ ...current, [slot]: modelId }));
        }
      });
    };

    if (ttsState === AiModelState.NotLoaded) {
      request(ModelSlot.tts);
    }
    if (sttState === AiModelState.NotLoaded) {
      request(ModelSlot.stt);
    }
    if (vadState === AiModelState.NotLoaded) {
      request(ModelSlot.vad);
    }
  }, [
    active,
    ttsState,
    sttState,
    vadState,
    ttsModelIdInUse,
    sttModelIdInUse,
    vadModelIdInUse,
    ensureVoiceEngine,
  ]);

  const isReady =
    voiceAssistantStatus.isChatReady &&
    voiceAssistantStatus.isSttReady &&
    voiceAssistantStatus.isTtsReady &&
    voiceAssistantStatus.isVadReady;

  const [status, setStatus] = useState<VoiceStatus>('idle');
  // Set as soon as the model has produced any answer text — a stopped or failed
  // turn counts, since the shared chat's history keeps whatever it produced.
  const [hasAnswered, setHasAnswered] = useState(false);

  // Guards the async start/stop transitions against a double tap. The rest of
  // the turn is serialised by `status` (the button dispatches on it) and by the
  // turn token below.
  const busyRef = useRef(false);
  // Bumped whenever a turn is cancelled or superseded, so a late-resolving step
  // (transcription, generation, synthesis) discards its result instead of
  // driving a turn the user has already moved on from.
  const turnRef = useRef(0);
  // True only while this hook has an `ask` in flight on the shared chat. The
  // stop flag is per chat handle, so cancelling unconditionally would also kill
  // an answer the chat screen is streaming (the voice screen is reachable
  // mid-generation), and the native worker runs asks one at a time anyway.
  const generatingRef = useRef(false);
  // This hook's hold on the process-wide record-mode session, when it has one.
  // Reference-counted in helpers/audioSession, so releasing here can't cut the
  // input route out from under the input bar's dictation.
  const releaseModeRef = useRef<(() => Promise<void>) | undefined>(undefined);

  // `active` read from an async callback that started before the screen left
  // the stage. Assigned during render so it is never a render behind.
  const activeRef = useRef(active);
  activeRef.current = active;

  // Captured PCM windows and the rate the hardware actually delivered. Refs, not
  // state, so onBuffer appends without a re-render per buffer.
  const chunksRef = useRef<Int16Array[]>([]);
  const sampleRateRef = useRef(TARGET_SAMPLE_RATE);

  // True only between the mic opening and the turn being handed off, so a
  // buffer still in flight when the capture ends can't start a second turn.
  const listeningRef = useRef(false);
  // stopAndAnswer is defined below but has to be reachable from onBuffer, which
  // is what detects the end of speech. Kept in a ref so onBuffer doesn't have to
  // be redefined (and the auto-stop re-armed) on every render.
  const stopAndAnswerRef = useRef<() => void>(() => undefined);

  // The backstop that closes the microphone when the detector doesn't — see
  // MAX_RECORDING_MS. Armed as the capture opens and cleared by every path that
  // closes it, so a turn that ends normally never reaches it.
  const capTimerRef = useRef<ReturnType<typeof setTimeout> | undefined>(
    undefined,
  );

  const clearRecordingCap = useCallback(() => {
    if (capTimerRef.current !== undefined) {
      clearTimeout(capTimerRef.current);
      capTimerRef.current = undefined;
    }
  }, []);

  const armRecordingCap = useCallback(() => {
    clearRecordingCap();
    capTimerRef.current = setTimeout(() => {
      capTimerRef.current = undefined;
      log(`useVoiceConversation: capture hit the ${MAX_RECORDING_MS} ms cap`);
      listeningRef.current = false;
      stopAndAnswerRef.current();
    }, MAX_RECORDING_MS);
  }, [clearRecordingCap]);

  const onBuffer = useCallback(
    (buffer: { data: ArrayBuffer; sampleRate: number }) => {
      // slice() copies by memcpy; Int16Array.from would go through the
      // iterator protocol and box every sample first, ~10 times a second.
      const chunk = new Int16Array(buffer.data).slice();
      chunksRef.current.push(chunk);
      sampleRateRef.current = buffer.sampleRate;
      // Feed the same window to the glow so it swells with the user's voice.
      voiceLevels.feedPcm(chunk, buffer.sampleRate);

      // With a voice detection model loaded, the user falling silent ends the
      // question and answering starts straight away — no second tap. Every
      // buffer is fed to it — including the first few, which land before
      // `startListening` has flipped the flag — so the speech it keeps matches
      // what was recorded; only acting on the result is gated.
      const speechEnded = speechService.push(chunk, buffer.sampleRate);

      if (speechEnded && listeningRef.current) {
        listeningRef.current = false;
        stopAndAnswerRef.current();
      }
    },
    [voiceLevels, speechService],
  );

  const { stream } = useAudioStream({
    sampleRate: TARGET_SAMPLE_RATE,
    channels: 1,
    encoding: 'int16',
    onBuffer,
  });

  const player = useAudioPlayer();
  const playerStatus = useAudioPlayerStatus(player);

  // Give up this hook's hold on record mode, so the answer can route back to
  // the speaker once no one else is still capturing.
  const releaseRecordingMode = useCallback(async () => {
    const release = releaseModeRef.current;
    releaseModeRef.current = undefined;
    await release?.();
  }, []);

  // Assemble the captured question, preferring the speech the detection model
  // kept — the same words with the silence around them trimmed off, at that
  // model's own fixed rate — so Whisper transcribes less audio and doesn't
  // hallucinate words into the quiet. Falls back to the unedited recording when
  // the model never settled on any speech: the user tapped stop early, or spoke
  // too briefly or too quietly to register.
  const drainCapture = useCallback((): {
    samples: Int16Array;
    sampleRate: number;
  } => {
    const chunks = chunksRef.current;
    chunksRef.current = [];

    const speech = speechService.takeSpeechToTranscribe();

    if (speech) {
      return { samples: speech, sampleRate: VAD_SAMPLE_RATE };
    }

    return { samples: concatPcm(chunks), sampleRate: sampleRateRef.current };
  }, [speechService]);

  // --- Persist a completed turn to the shared conversation -------------------
  // Writes the question and the answer to the conversation currently in use,
  // creating one (titled after the question) if the voice turn is the first
  // message. `content` keeps the raw generation (thinking blocks included) so a
  // persisted voice turn matches a typed one on reload; `notifyConversationSync`
  // then lets the chat root display it (and adopt a freshly created conversation).
  const persistTurn = useCallback(
    async (
      // Captured when the turn started, not read back from app state here: a
      // model switch mid-generation rewrites those ids, and re-reading them
      // would file this exchange under whichever model happened to be selected
      // by the time the database write ran.
      target: { conversationId?: number; modelId: number },
      question: string,
      answerText: string,
      toolInvocations: ToolInvocation[],
      metrics: { tokensPerSecond?: number; timeToFirstToken?: number },
      systemMessage?: string,
    ) => {
      try {
        const conversationId =
          target.conversationId ??
          (await insertConversation({
            title: question,
            modelId: target.modelId,
          }));

        // The target captured at the start of the turn can be gone by now — a
        // turn runs for seconds across transcribe, generate, synthesize and
        // play, and Delete chat (or deleting the model, which cascades) can
        // land anywhere in there. Both writes below no-op in that case rather
        // than raising `FOREIGN KEY constraint failed`, so bail on the first
        // one instead of half-writing a turn into a conversation nothing shows.
        if (conversationId === undefined) {
          return;
        }

        // The question is always written: `ask` has already appended it to the
        // shared chat's history, so skipping it here would leave the model
        // answering later messages from an exchange nothing can show.
        const questionId = await insertMessage({
          conversationId,
          role: 'user',
          content: question,
          documentsPath: [],
        });

        if (questionId === undefined) {
          return;
        }

        if (hasMessageContent(answerText)) {
          await insertMessage({
            conversationId,
            role: 'assistant',
            content: answerText,
            documentsPath: [],
            toolInvocations,
            ...metrics,
          });
        }

        if (systemMessage !== undefined) {
          await insertMessage({
            conversationId,
            role: 'system',
            content: systemMessage,
            documentsPath: [],
          });
        }

        notifyConversationSync({
          conversationId,
          modelId: target.modelId,
          created: target.conversationId === undefined,
        });
      } catch (error) {
        log('useVoiceConversation persist turn', error, { capture: true });
      }
    },
    [],
  );

  // --- Transcribe → answer → synthesize → play -------------------------------
  const runTurn = useCallback(async () => {
    const turn = turnRef.current;
    // A closed screen abandons the turn as surely as a cancel does, so the stage
    // is part of every phase boundary below rather than only of stopAll. The
    // token alone would miss a turn handed over *after* the screen closed —
    // stopAndAnswer awaits the audio session before calling us, and a turn that
    // starts after stopAll bumped the token captures the new one and reads as
    // current for the rest of its life.
    const isCurrent = () => turn === turnRef.current && activeRef.current;

    // Nothing below can be called off once it has started: nobodywho gives
    // transcription and synthesis no cancel, only generation. So an abandoned
    // turn must not start them in the first place.
    if (!isCurrent()) {
      setStatus('idle');
      return;
    }

    const { samples, sampleRate } = drainCapture();

    if (samples.length === 0) {
      setStatus('idle');
      return;
    }

    const chatInstance = chat.current;

    if (!chatInstance) {
      setStatus('idle');
      return;
    }

    // Where this turn will be filed. Read once, up front, so the whole turn is
    // attributed to the model that actually answers it (see persistTurn).
    const { conversationIdInUse, modelIdInUse } = getAppState();

    if (modelIdInUse === undefined) {
      setStatus('idle');
      return;
    }

    const target = {
      conversationId: conversationIdInUse,
      modelId: modelIdInUse,
    };

    // 1. Transcribe the captured question. Borrowed rather than read off the
    // ref: transcription can't be cancelled, so a dispose racing it has to wait
    // for it rather than free the engine mid-call.
    setStatus('transcribing');
    let question: string;

    try {
      const transcript = await borrowStt(instance =>
        instance.transcribePcm(samples, sampleRate).completed(),
      );

      if (transcript === undefined) {
        setStatus('idle');
        return;
      }

      question = cleanTranscript(transcript);
    } catch (error) {
      log('useVoiceConversation transcribe', error, { capture: true });
      setStatus(isCurrent() ? 'error' : 'idle');
      return;
    }

    // Transcription can't be cancelled, so a turn abandoned while it ran leaves
    // its phase on screen until it lands here. Settle back to idle now.
    if (!isCurrent()) {
      setStatus('idle');
      return;
    }

    if (!question) {
      setStatus('idle');
      return;
    }

    // 2. Answer it with the shared chat model, streaming to accumulate. Capture
    // any tool calls the model makes along the way, so the persisted turn
    // reconstructs like a typed one (toModelHistory expands them on reload).
    setStatus('thinking');

    // Mirrors the typed path: templates that spend the opening reasoning
    // delimiter in the prompt need it written back, or the reasoning reads as
    // part of the answer — and gets spoken aloud below.
    // Read at turn time: the input bar's switch may have flipped it since the
    // chat loaded, and it applies without a reload.
    // A typed turn may have left the conversation digest running on this same
    // chat. It restores the history it captured when it ends, so let it finish
    // first or it would wipe this turn (and answer under its system prompt).
    await settleConversationDigest();

    if (!isCurrent()) {
      setStatus('idle');
      return;
    }

    const thinkingOn =
      chatCanThink &&
      (getAppState().assistantConfig ?? DEFAULT_ASSISTANT_CONFIG).thinking;
    await applyThinking(chatInstance, thinkingOn);
    // A typed web-search turn may have withheld the tools on this same chat.
    await applyToolCalling(chatInstance, true);

    const thinkOpenWriter = createThinkOpenWriter(
      thinkingOn ? chatThinkOpen : undefined,
    );
    let answer = thinkOpenWriter.write('turn', '');

    const startedAt = Date.now();
    let firstTokenAt: number | undefined;
    let tokenCount = 0;

    const toolInvocations: ToolInvocation[] = [];
    const unsubscribeTools = subscribeToolInvocations(invocation => {
      toolInvocations.push(invocation);
      answer = thinkOpenWriter.write('toolResult', answer);
    });

    let failure: string | undefined;

    // From here the question is in the shared chat's history, and so is whatever
    // the model produces — the native worker appends the assistant turn even
    // when generation is stopped early, with no rollback.
    generatingRef.current = true;

    let answerStream: ChatTokenStream | undefined;

    try {
      answerStream = await chatInstance.ask(question);

      for await (const token of answerStream) {
        if (!isCurrent()) {
          break;
        }

        if (firstTokenAt === undefined) {
          firstTokenAt = Date.now();
        }

        tokenCount += 1;
        answer += token;
      }
    } catch (error) {
      log('useVoiceConversation generate', error, {
        capture: chatEngineErrorKind(error) === undefined,
      });
      failure = chatFailureMessage(t, error);
    } finally {
      generatingRef.current = false;
      unsubscribeTools();
    }

    const metrics = computeGenerationMetrics(
      startedAt,
      firstTokenAt,
      answerStream?.tokenCount?.() ?? tokenCount,
    );

    if (hasMessageContent(answer)) {
      setHasAnswered(true);
    }

    // A stopped or failed turn still has to reach the database, or the model
    // would keep answering later messages from an exchange neither the chat
    // screen nor the history on reload contains. Mirrors the typed path, which
    // persists the partial answer plus a system message: why it failed, or "generation
    // stopped" when the user cancelled or the chat was released under the turn.
    if (failure !== undefined || !isCurrent()) {
      const interrupted = !isCurrent() || chat.current !== chatInstance;

      await persistTurn(
        target,
        question,
        answer,
        toolInvocations,
        metrics,
        interrupted ? t('screens.chat.generation.stopped') : failure,
      );
      setStatus(failure !== undefined && isCurrent() ? 'error' : 'idle');
      return;
    }

    // Record the completed turn so it appears in the chat screen. Persisting
    // before playback keeps the transcript even if synthesis or play fails.
    await persistTurn(target, question, answer, toolInvocations, metrics);

    // Persisting awaits the database, so the user may have cancelled by now —
    // check before spending seconds synthesizing an answer nobody will hear.
    if (!isCurrent()) {
      setStatus('idle');
      return;
    }

    const spoken = stripThinkingBlocks(answer).trim();

    if (!spoken) {
      setStatus('idle');
      return;
    }

    // 3. Synthesize the answer to a WAV. Long answers take seconds here, so
    // this gets its own phase rather than leaving "thinking" on screen after
    // the model has finished thinking.
    setStatus('synthesizing');

    let wav: Uint8Array | undefined;
    try {
      wav = await borrowTts(engine => synthesizeSpeech(engine, spoken));
    } catch (error) {
      log('useVoiceConversation synthesize', error, { capture: true });
      setStatus(isCurrent() ? 'error' : 'idle');
      return;
    }
    if (wav === undefined || !isCurrent()) {
      setStatus('idle');
      return;
    }

    // 4. Play it, driving the glow from the answer's own loudness envelope.
    try {
      const file = new File(Paths.cache, PLAYBACK_FILE);
      file.write(wav);
      player.replace({ uri: file.uri });
      voiceLevels.speak(wavToEnvelope(wav));
      setStatus('speaking');
      player.play();
    } catch (error) {
      log('useVoiceConversation play', error, { capture: true });
      voiceLevels.rest();
      setStatus(isCurrent() ? 'error' : 'idle');
    }
  }, [
    chat,
    chatCanThink,
    chatThinkOpen,
    borrowStt,
    borrowTts,
    drainCapture,
    voiceLevels,
    player,
    persistTurn,
    t,
  ]);

  // --- Button transitions ----------------------------------------------------
  const startListening = useCallback(async () => {
    if (busyRef.current || !isReady) {
      return;
    }

    busyRef.current = true;

    // Bumped up front, so a stop landing while the awaits below are in flight
    // is visible here. Without it a cancel during the permission prompt is
    // ignored, the microphone opens behind the closed screen, and no effect is
    // left to close it — the turn then runs to completion off-stage.
    const turn = ++turnRef.current;
    const abandoned = () => turn !== turnRef.current || !activeRef.current;

    try {
      const { granted } = await requestMicrophonePermission();

      if (!granted) {
        onPermissionDenied?.();
        return;
      }

      if (abandoned()) {
        return;
      }

      chunksRef.current = [];
      sampleRateRef.current = TARGET_SAMPLE_RATE;
      speechService.reset();

      releaseModeRef.current = await acquireRecordingMode();

      if (abandoned()) {
        await releaseRecordingMode();
        return;
      }

      await stream.start();

      if (abandoned()) {
        stream.stop();
        await releaseRecordingMode();
        return;
      }

      voiceLevels.listen();
      listeningRef.current = true;
      armRecordingCap();

      setStatus('listening');
    } catch (error) {
      log('useVoiceConversation start', error);
      await releaseRecordingMode();
      voiceLevels.rest();

      setStatus('error');
    } finally {
      busyRef.current = false;
    }
  }, [
    isReady,
    onPermissionDenied,
    stream,
    voiceLevels,
    releaseRecordingMode,
    speechService,
    armRecordingCap,
  ]);

  const stopAndAnswer = useCallback(async () => {
    if (busyRef.current) {
      return;
    }
    busyRef.current = true;
    listeningRef.current = false;
    clearRecordingCap();

    try {
      try {
        stream.stop();
      } catch (error) {
        log('useVoiceConversation stop stream', error);
      }

      await releaseRecordingMode();
      voiceLevels.rest();
      await runTurn();
    } finally {
      busyRef.current = false;
    }
  }, [stream, releaseRecordingMode, voiceLevels, runTurn, clearRecordingCap]);

  // Republish the latest stopAndAnswer for the auto-stop above. Assigning during
  // render (rather than in an effect) keeps it current even if a buffer arrives
  // before effects flush.
  stopAndAnswerRef.current = stopAndAnswer;

  // Cancel this hook's own generation, if it has one. Never call this while the
  // chat screen owns the stream: the stop flag belongs to the chat handle, not
  // to a turn, so it would cut short an answer being typed out there.
  const stopOwnGeneration = useCallback(() => {
    if (!generatingRef.current) {
      return;
    }
    try {
      chat.current?.stopGeneration();
    } catch (error) {
      log('useVoiceConversation stop generation', error);
    }
  }, [chat]);

  // Abandon the current turn and return to idle. Only reachable by tapping stop
  // while the answer plays: the phases before that run to completion.
  const abort = useCallback(() => {
    turnRef.current += 1;
    listeningRef.current = false;
    clearRecordingCap();
    speechService.reset();
    stopOwnGeneration();
    try {
      player.pause();
    } catch (error) {
      log('useVoiceConversation pause', error);
    }
    voiceLevels.rest();
    setStatus('idle');
  }, [
    stopOwnGeneration,
    player,
    voiceLevels,
    speechService,
    clearRecordingCap,
  ]);

  const toggle = useCallback(() => {
    if (!isReady) {
      return;
    }

    switch (status) {
      case 'idle':
      case 'error':
        startListening();
        break;
      case 'listening':
        stopAndAnswer();
        break;
      // Transcribing, thinking and synthesizing are absent on purpose: they run
      // to completion, and the screen shows a spinner in place of the button
      // while they do. Only playback can be cut short.
      case 'speaking':
        abort();
        break;
      default:
        break;
    }
  }, [isReady, status, startListening, stopAndAnswer, abort]);

  // Playback finished on its own → settle the glow and return to idle.
  useEffect(() => {
    if (playerStatus.didJustFinish) {
      voiceLevels.rest();
      setStatus(current => (current === 'speaking' ? 'idle' : current));
    }
  }, [playerStatus.didJustFinish, voiceLevels]);

  // Stop everything when the screen leaves the stage or a required model is torn
  // down (model switch, backgrounding). Leaves the mic and player released and
  // the glow at rest, so reopening the screen starts clean.
  const stopAll = useCallback(() => {
    turnRef.current += 1;
    listeningRef.current = false;
    clearRecordingCap();
    // Without this the model would keep generating to the end of the answer off
    // screen: dropping out of the token loop only closes the iterator, which
    // never reaches the native worker's stop flag.
    stopOwnGeneration();
    try {
      stream.stop();
    } catch {
      // not recording
    }
    try {
      player.pause();
    } catch {
      // nothing playing
    }
    chunksRef.current = [];
    speechService.reset();
    speechService.release();
    releaseRecordingMode();
    voiceLevels.rest();
    setStatus(current => (current === 'transcribing' ? current : 'idle'));
    setHasAnswered(false);
  }, [
    stopOwnGeneration,
    stream,
    player,
    releaseRecordingMode,
    voiceLevels,
    speechService,
    clearRecordingCap,
  ]);

  stopAllRef.current = stopAll;

  useEffect(() => {
    if (!active || !isReady) {
      stopAll();
    }
  }, [active, isReady, stopAll]);

  useEffect(() => {
    return () => stopAll();
  }, [stopAll]);

  const isBusy =
    status === 'transcribing' ||
    status === 'thinking' ||
    status === 'synthesizing' ||
    status === 'speaking';

  return {
    status: isReady ? status : 'unavailable',
    voiceAssistantStatus,
    isBusy,
    hasAnswered,
    toggle,
  };
};
