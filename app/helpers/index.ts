import { isIOS, isAndroid, getIOSVersion, isIOS26OrLater } from './platform';
import { log } from './log';
import { isHttpUrl, openExternalUrl } from './openExternalUrl';
import {
  FEEDBACK_EMAIL,
  feedbackMailtoUrl,
  openFeedbackEmail,
} from './feedbackEmail';
import { capitalize } from './string';
import { safeJsonParse } from './json';
import { getMarkdownStyle } from './markdown';
import {
  applyThinking,
  createThinkOpenWriter,
  hasMessageContent,
  implicitThinkOpen,
  parseThinking,
  stripThinkingBlocks,
} from './thinking';
import { applyToolCalling } from './toolCalling';
import { haptics } from './haptics';
import { getFamilyIcon } from './familyIcon';
import { ALL_PIPELINES_ICON, getPipelineIcon } from './pipelineIcon';
import { copyToClipboard } from './clipboard';
import { deleteModelFiles } from './modelFiles';
import {
  byCatalogueOrder,
  fetchModelCatalogue,
  isModelCatalogue,
  MODELS_URL,
} from './modelCatalogue';
import {
  APP_LICENCES,
  fetchModelLicences,
  isModelLicenceList,
  LICENCES_URL,
  WEB_SEARCH_PROVIDERS,
} from './licences';
import {
  curatedChatModel,
  curatedOnboardingModels,
  FIRST_PICK_TAG,
  AGENTIC_TAG,
  supportsToolCalling,
  onboardingChatModel,
  curatedAvailability,
  RECOMMENDED_TAG,
  CURATED_TEXT_MODELS,
  CURATED_VOICE_ONLY_MODELS,
  CURATED_VOICE_PIPELINE_MODELS,
  CURATED_SEARCH_MODELS,
} from './curatedModels';
import {
  downloadModelPart,
  downloadedPartPath,
  deleteModelDirectory,
  modelDirectoryPath,
  listModelFiles,
  listModelSubdirectories,
  NetworkError,
  HttpStatusError,
  DownloadAbortedError,
  isPermanentDownloadFailure,
  stopModelTransfers,
} from './modelDownload';
import { toFileUri, toPlainPath } from './fileUri';
import {
  deviceRamGB,
  filterModelsByDeviceMemory,
  fitsInDeviceMemory,
  TWELVE_GB_PHONE_MIN_RAM_GB,
  modelRequiredMemoryGB,
  multimodalContextSize,
} from './deviceMemory';
import {
  availableDiskSpaceGB,
  checkDiskSpaceForModel,
  checkDiskSpaceForModels,
  modelDownloadProgress,
  modelDownloadSizeGB,
  overallDownloadProgress,
  progressPercent,
  sizeWeightedProgress,
} from './diskSpace';
import { sleep } from './async';
import {
  captureImageToMessageDocuments,
  pickAudioToMessageDocuments,
  pickImageToMessageDocuments,
} from './mediaPicker';
import {
  holdForeground,
  isForegroundHeld,
  resetForegroundHoldForTests,
} from './foregroundHold';
import {
  deleteMessageDocuments,
  messageDocumentName,
  messageDocumentKind,
  messageDocumentUri,
  resolveMessageDocumentPath,
} from './messageDocuments';
import { toChatHistory, toModelHistory } from './chatHistory';
import {
  splitIntoChunks,
  concatWavs,
  synthesizeChunked,
  synthesizeSpeech,
} from './ttsAudio';
import { resolveTtsPrefs } from './ttsVoices';
import { resolveSttQuantization } from './sttModel';
import { STT_LANGUAGE_OPTIONS, WHISPER_LANGUAGES } from './sttLanguages';
import { cleanTranscript } from './transcript';
import {
  ttsEngineForArchitecture,
  ttsEngineForFamily,
  ttsEngineForModel,
} from './ttsEngine';
import { micBands, wavToEnvelope } from './audioLevels';
import { concatPcm, resamplePcm } from './pcm';
import {
  acquireRecordingMode,
  MAX_RECORDING_MS,
  requestMicrophonePermission,
  resetRecordingModeForTests,
} from './audioSession';
import { computeGenerationMetrics } from './generationMetrics';
import { parameterCountLabel } from './parameterCount';
import { modelSizeLabel } from './modelSize';
import { colorBetween, parseColor, withAlpha } from './color';

export type { AudioBands, AudioEnvelope } from './audioLevels';
export type { Rgba } from './color';
export type { TtsEngine, TtsLanguageOption } from './ttsEngine';
export type { SttLanguageOption } from './sttLanguages';
export type { PipelineIcon } from './pipelineIcon';
export type { DiskSpaceCheck } from './diskSpace';
export type {
  CuratedModel,
  CuratedAvailability,
  ModelInventory,
  ModelSetup,
} from './curatedModels';
export type { DeviceCatalogue } from './modelCatalogue';
export type {
  ImplicitThinkOpen,
  ParsedThinking,
  ThinkOpenWriter,
  ThinkPrefillSite,
} from './thinking';

export {
  getFamilyIcon,
  ALL_PIPELINES_ICON,
  getPipelineIcon,
  deleteModelFiles,
  downloadModelPart,
  downloadedPartPath,
  deleteModelDirectory,
  modelDirectoryPath,
  listModelFiles,
  listModelSubdirectories,
  NetworkError,
  HttpStatusError,
  DownloadAbortedError,
  isPermanentDownloadFailure,
  stopModelTransfers,
  toFileUri,
  toPlainPath,
  deviceRamGB,
  filterModelsByDeviceMemory,
  fitsInDeviceMemory,
  TWELVE_GB_PHONE_MIN_RAM_GB,
  modelRequiredMemoryGB,
  multimodalContextSize,
  availableDiskSpaceGB,
  checkDiskSpaceForModel,
  checkDiskSpaceForModels,
  modelDownloadProgress,
  modelDownloadSizeGB,
  overallDownloadProgress,
  progressPercent,
  sizeWeightedProgress,
  captureImageToMessageDocuments,
  pickAudioToMessageDocuments,
  pickImageToMessageDocuments,
  holdForeground,
  isForegroundHeld,
  resetForegroundHoldForTests,
  deleteMessageDocuments,
  messageDocumentName,
  messageDocumentKind,
  messageDocumentUri,
  resolveMessageDocumentPath,
  isIOS,
  isAndroid,
  getIOSVersion,
  isIOS26OrLater,
  log,
  capitalize,
  safeJsonParse,
  getMarkdownStyle,
  applyThinking,
  applyToolCalling,
  createThinkOpenWriter,
  hasMessageContent,
  implicitThinkOpen,
  parseThinking,
  stripThinkingBlocks,
  haptics,
  copyToClipboard,
  sleep,
  toChatHistory,
  toModelHistory,
  splitIntoChunks,
  concatWavs,
  synthesizeChunked,
  synthesizeSpeech,
  resolveTtsPrefs,
  resolveSttQuantization,
  STT_LANGUAGE_OPTIONS,
  WHISPER_LANGUAGES,
  cleanTranscript,
  ttsEngineForArchitecture,
  ttsEngineForFamily,
  ttsEngineForModel,
  micBands,
  wavToEnvelope,
  concatPcm,
  resamplePcm,
  acquireRecordingMode,
  MAX_RECORDING_MS,
  requestMicrophonePermission,
  resetRecordingModeForTests,
  computeGenerationMetrics,
  parameterCountLabel,
  modelSizeLabel,
  MODELS_URL,
  fetchModelCatalogue,
  isModelCatalogue,
  byCatalogueOrder,
  curatedChatModel,
  curatedOnboardingModels,
  FIRST_PICK_TAG,
  AGENTIC_TAG,
  supportsToolCalling,
  onboardingChatModel,
  curatedAvailability,
  RECOMMENDED_TAG,
  CURATED_TEXT_MODELS,
  CURATED_VOICE_ONLY_MODELS,
  CURATED_VOICE_PIPELINE_MODELS,
  CURATED_SEARCH_MODELS,
  colorBetween,
  parseColor,
  withAlpha,
  isHttpUrl,
  openExternalUrl,
  FEEDBACK_EMAIL,
  feedbackMailtoUrl,
  openFeedbackEmail,
  APP_LICENCES,
  fetchModelLicences,
  isModelLicenceList,
  LICENCES_URL,
  WEB_SEARCH_PROVIDERS,
};
