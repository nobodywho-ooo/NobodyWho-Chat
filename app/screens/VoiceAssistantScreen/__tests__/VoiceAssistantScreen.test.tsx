import React from 'react';
import { Platform } from 'react-native';
import { render, act, fireEvent } from '@testing-library/react-native';

import { getAppState, setAppState } from 'database';
import { buildModel } from 'jest/factories/model';
import { mockUseSlotModel } from 'jest/mock/hooks';
import { ModelPipeline } from 'types';
import { AiServiceProvider, useAiService } from 'services';

import { VoiceAssistantScreen } from '../VoiceAssistantScreen';

const chatModel = buildModel(1, {
  parts: [
    {
      url: 'https://example.com/model.gguf',
      fileName: 'model.gguf',
      type: 'chat-model',
      path: '/models/1/model.gguf',
      sizeGB: 1,
    },
  ],
});

const ttsModel = buildModel(7, {
  pipeline: ModelPipeline.textToSpeech,
  family: 'Supertonic',
});

const sttModel = buildModel(11, {
  pipeline: ModelPipeline.speechToText,
  family: 'Whisper',
});

const vadModel = buildModel(12, {
  pipeline: ModelPipeline.voiceActivityDetection,
  family: 'Silero',
});

// Reaches the shared AiService from inside the provider, so a test can load
// models into it exactly as the app's navigator does.
let service: ReturnType<typeof useAiService>;

const CaptureService = () => {
  service = useAiService();
  return null;
};

const renderScreen = async (showPreferences = false) =>
  await render(
    <AiServiceProvider>
      <CaptureService />
      <VoiceAssistantScreen
        onOpenModels={jest.fn()}
        showPreferences={showPreferences}
        onCanOpenPreferencesChange={jest.fn()}
      />
    </AiServiceProvider>,
  );

test('prompts to set up voice models when none are loaded', async () => {
  const screen = await renderScreen();

  // With nothing loaded the screen shows the setup checklist…
  expect(screen.getByText('screens.voiceAssistant.setup.title')).toBeTruthy();
  // …listing every model hands-free chat needs, detection included.
  expect(screen.getByText('screens.voiceAssistant.setup.chat')).toBeTruthy();
  expect(screen.getByText('screens.voiceAssistant.setup.stt')).toBeTruthy();
  expect(screen.getByText('screens.voiceAssistant.setup.tts')).toBeTruthy();
  expect(screen.getByText('screens.voiceAssistant.setup.vad')).toBeTruthy();
});

test('stays unavailable until the voice detection model is loaded too', async () => {
  const screen = await renderScreen();

  // Chat, transcription and speech loaded — everything except detection.
  await act(async () => {
    await service.slots.chat.create({ model: chatModel });
    await service.slots.stt.create({ model: sttModel });
    await service.slots.tts.create({ model: ttsModel });
  });

  // Nothing would notice the user had stopped talking, so the screen is not
  // usable yet and keeps asking for the missing model.
  expect(screen.getByText('screens.voiceAssistant.setup.title')).toBeTruthy();

  await act(async () => {
    await service.slots.vad.create({ model: vadModel });
  });

  expect(screen.queryByText('screens.voiceAssistant.setup.title')).toBeNull();
  expect(screen.getByText('screens.voiceAssistant.status.idle')).toBeTruthy();
});

describe('preferences', () => {
  beforeEach(async () => {
    // Whisper matches no TTS engine, so only the speech-to-text block renders.
    mockUseSlotModel.mockReturnValue(sttModel);
    await setAppState({ assistantConfig: undefined });
  });

  afterEach(() => {
    mockUseSlotModel.mockReturnValue(undefined);
    jest.restoreAllMocks();
  });

  test('iOS shows the native sections, and picking a language saves it', async () => {
    jest.replaceProperty(Platform, 'OS', 'ios');
    const screen = await renderScreen(true);

    const [picker] = screen.container.queryAll(
      node =>
        node.type === 'Picker' &&
        node.props.label === 'screens.customizeAssistant.sttLanguage',
    );
    await fireEvent(picker, 'selectionChange', 'da');

    expect(getAppState().assistantConfig?.sttLanguage).toBe('da');
  });

  test('Android keeps the accordion', async () => {
    jest.replaceProperty(Platform, 'OS', 'android');
    const screen = await renderScreen(true);

    expect(
      screen.getByLabelText('screens.customizeAssistant.speechToText'),
    ).toBeTruthy();
    expect(
      screen.container.queryAll(node => node.type === 'Picker'),
    ).toHaveLength(0);
  });
});
