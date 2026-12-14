import React from 'react';
import { Platform } from 'react-native';
import { render, fireEvent, act } from '@testing-library/react-native';

import { getAppState, setAppState, DEFAULT_ASSISTANT_CONFIG } from 'database';
import { buildModel } from 'jest/factories/model';
import { mockUseSlotModel } from 'jest/mock/hooks';
import { ModelPipeline } from 'types';

import {
  CustomizeAssistantScreen,
  TOKENS_MAX,
  TOKENS_MIN,
  TOKENS_STEP,
} from '../CustomizeAssistantScreen';

beforeEach(async () => {
  // The screen mounts the voice preference blocks; with no model in either
  // slot they stay hidden (the default mock already returns undefined).
  mockUseSlotModel.mockReturnValue(undefined);
  await setAppState({ assistantConfig: undefined });
});

const renderScreen = async () => {
  const screen = await render(<CustomizeAssistantScreen />);
  await act(async () => {});
  return screen;
};

describe('on Android', () => {
  beforeEach(() => {
    jest.replaceProperty(Platform, 'OS', 'android');
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  // RN's AndroidSwitch host: `on` is its value, and it reports a flip
  // through onChange's nativeEvent.
  const switches = (screen: Awaited<ReturnType<typeof renderScreen>>) =>
    screen.container.queryAll(node => node.type === 'AndroidSwitch');

  const flip = (node: ReturnType<typeof switches>[number], value: boolean) =>
    fireEvent(node, 'change', { nativeEvent: { value } });

  test('renders correctly CustomizeAssistantScreen', async () => {
    const screen = await renderScreen();
    expect(screen.toJSON()).toMatchSnapshot();
  });

  test('toggling thinking persists the config', async () => {
    const screen = await renderScreen();

    const [thinkingSwitch] = switches(screen);
    await flip(thinkingSwitch, false);

    expect(getAppState().assistantConfig).toEqual({
      ...DEFAULT_ASSISTANT_CONFIG,
      thinking: false,
    });
  });

  test('toggling tool calling persists the config', async () => {
    const screen = await renderScreen();

    const [, toolCallingSwitch] = switches(screen);
    await flip(toolCallingSwitch, false);

    expect(getAppState().assistantConfig).toEqual({
      ...DEFAULT_ASSISTANT_CONFIG,
      toolCalling: false,
    });
  });

  test('message starters are off by default, and toggling persists the config', async () => {
    const screen = await renderScreen();

    const startersSwitch = screen.getByTestId('message-starters-switch');
    expect(startersSwitch.props.on).toBe(false);

    await flip(startersSwitch, true);

    expect(getAppState().assistantConfig).toEqual({
      ...DEFAULT_ASSISTANT_CONFIG,
      messageStarters: true,
    });
  });

  test('the stepper changes max tokens by 500 and clamps at both ends', async () => {
    const screen = await renderScreen();

    const plus = screen.getByLabelText(
      'screens.customizeAssistant.increaseMaxTokens',
    );
    const minus = screen.getByLabelText(
      'screens.customizeAssistant.decreaseMaxTokens',
    );
    const shows = (value: number) => screen.getByText(String(value));

    // One press moves exactly one step off the default.
    await fireEvent.press(plus);
    shows(DEFAULT_ASSISTANT_CONFIG.contextSize + TOKENS_STEP);

    // Walking the rest of the way up lands on the ceiling, and the press past it
    // is inert — the default no longer sits at the maximum, so this is the only
    // thing actually covering the upper clamp.
    const upPresses =
      (TOKENS_MAX - DEFAULT_ASSISTANT_CONFIG.contextSize) / TOKENS_STEP;
    for (let i = 1; i < upPresses; i++) {
      await fireEvent.press(plus);
    }
    shows(TOKENS_MAX);

    await fireEvent.press(plus);
    shows(TOKENS_MAX);

    // And back down to the floor, where the decrease button is likewise inert.
    const downPresses = (TOKENS_MAX - TOKENS_MIN) / TOKENS_STEP;
    for (let i = 0; i < downPresses; i++) {
      await fireEvent.press(minus);
    }
    shows(TOKENS_MIN);

    await fireEvent.press(minus);
    shows(TOKENS_MIN);
  });

  test('max tokens are saved once, when the screen closes', async () => {
    const screen = await renderScreen();
    const plus = screen.getByLabelText(
      'screens.customizeAssistant.increaseMaxTokens',
    );

    // Each saved step would reload the chat model: none is saved while stepping.
    await fireEvent.press(plus);
    await fireEvent.press(plus);
    expect(getAppState().assistantConfig).toBeUndefined();

    await screen.unmount();
    expect(getAppState().assistantConfig).toEqual({
      ...DEFAULT_ASSISTANT_CONFIG,
      contextSize: DEFAULT_ASSISTANT_CONFIG.contextSize + 2 * TOKENS_STEP,
    });
  });

  test('a save keeps what was written elsewhere while the screen was open', async () => {
    const screen = await renderScreen();
    const input = screen.getByPlaceholderText(
      'screens.customizeAssistant.systemPromptPlaceholder',
    );
    await fireEvent.changeText(input, 'You are a pirate.');

    // The chat's thinking switch and a new voice model's defaults write here too.
    await act(async () => {
      await setAppState({
        assistantConfig: {
          ...DEFAULT_ASSISTANT_CONFIG,
          thinking: false,
          ttsVoice: 'af_heart',
        },
      });
    });

    await screen.unmount();
    expect(getAppState().assistantConfig).toEqual({
      ...DEFAULT_ASSISTANT_CONFIG,
      thinking: false,
      ttsVoice: 'af_heart',
      systemPrompt: 'You are a pirate.',
    });
  });

  test('editing the system prompt persists on end editing', async () => {
    const screen = await renderScreen();

    const input = screen.getByPlaceholderText(
      'screens.customizeAssistant.systemPromptPlaceholder',
    );
    await fireEvent.changeText(input, 'You are a pirate.');
    // Typing alone is not persisted yet — only the local state changes.
    expect(getAppState().assistantConfig).toBeUndefined();

    await fireEvent(input, 'endEditing');
    expect(getAppState().assistantConfig).toEqual({
      ...DEFAULT_ASSISTANT_CONFIG,
      systemPrompt: 'You are a pirate.',
    });
  });

  test('pending changes are persisted when the screen closes', async () => {
    const screen = await renderScreen();

    const input = screen.getByPlaceholderText(
      'screens.customizeAssistant.systemPromptPlaceholder',
    );
    await fireEvent.changeText(input, 'You are a pirate.');
    expect(getAppState().assistantConfig).toBeUndefined();

    await screen.unmount();
    expect(getAppState().assistantConfig).toEqual({
      ...DEFAULT_ASSISTANT_CONFIG,
      systemPrompt: 'You are a pirate.',
    });
  });

  // --- Speech to text --------------------------------------------------------
  // The language is a load-time option, so picking one here has to reach the
  // stored config: that is what the navigator reloads the engine from.
  describe('with a transcription model in use', () => {
    beforeEach(() => {
      // Whisper matches no TTS engine, so only the speech-to-text block renders.
      mockUseSlotModel.mockReturnValue(
        buildModel(11, {
          pipeline: ModelPipeline.speechToText,
          family: 'Whisper',
        }),
      );
    });

    test('picking a language persists its Whisper code', async () => {
      const screen = await renderScreen();
      await fireEvent.press(
        screen.getByLabelText('screens.customizeAssistant.speechToText'),
      );

      await fireEvent.press(screen.getByLabelText('Danish'));

      expect(getAppState().assistantConfig).toEqual({
        ...DEFAULT_ASSISTANT_CONFIG,
        sttLanguage: 'da',
      });
    });

    test('picking Automatic clears the language back to auto-detection', async () => {
      await setAppState({
        assistantConfig: { ...DEFAULT_ASSISTANT_CONFIG, sttLanguage: 'da' },
      });
      const screen = await renderScreen();
      await fireEvent.press(
        screen.getByLabelText('screens.customizeAssistant.speechToText'),
      );

      await fireEvent.press(
        screen.getByLabelText(
          'screens.customizeAssistant.sttLanguageAutomatic',
        ),
      );

      expect(getAppState().assistantConfig?.sttLanguage).toBeUndefined();
    });
  });
});

// --- iOS: SwiftUI Form ------------------------------------------------------
// The controls are host mocks of @expo/ui: find them by type and label, and
// drive them through their native callbacks.
describe('on iOS', () => {
  const control = (
    screen: Awaited<ReturnType<typeof renderScreen>>,
    type: string,
    label?: string,
  ) =>
    screen.container.queryAll(
      node =>
        node.type === type &&
        (label === undefined || node.props.label === label),
    )[0];

  test('renders correctly the form', async () => {
    const screen = await renderScreen();
    expect(screen.toJSON()).toMatchSnapshot();
  });

  test('explains each setting in its section footer', async () => {
    const screen = await renderScreen();

    expect(
      screen.getByText('screens.customizeAssistant.temperatureSubtitle'),
    ).toBeTruthy();
    expect(
      screen.getByText('screens.customizeAssistant.thinkingSubtitle'),
    ).toBeTruthy();
  });

  test('toggling thinking persists the config', async () => {
    const screen = await renderScreen();

    await fireEvent(
      control(screen, 'Toggle', 'screens.customizeAssistant.thinking'),
      'isOnChange',
      false,
    );

    expect(getAppState().assistantConfig).toEqual({
      ...DEFAULT_ASSISTANT_CONFIG,
      thinking: false,
    });
  });

  test('the temperature is saved when the slider is released', async () => {
    const screen = await renderScreen();
    const slider = control(screen, 'SwiftUISlider');

    await fireEvent(slider, 'valueChange', 1.5);
    expect(getAppState().assistantConfig).toBeUndefined();
    expect(screen.getByText('1.5')).toBeTruthy();

    await fireEvent(slider, 'editingChanged', false);
    expect(getAppState().assistantConfig).toEqual({
      ...DEFAULT_ASSISTANT_CONFIG,
      temperature: 1.5,
    });
  });

  test('the stepper saves max tokens within its bounds', async () => {
    const screen = await renderScreen();
    const stepper = control(
      screen,
      'Stepper',
      'screens.customizeAssistant.maxTokens',
    );

    expect(stepper.props).toMatchObject({
      min: TOKENS_MIN,
      max: TOKENS_MAX,
      step: TOKENS_STEP,
    });

    await fireEvent(stepper, 'valueChange', TOKENS_MAX);
    // Saved once on the way out: each saved step would reload the chat model.
    expect(getAppState().assistantConfig).toBeUndefined();

    await screen.unmount();
    expect(getAppState().assistantConfig?.contextSize).toBe(TOKENS_MAX);
  });

  test('the system prompt is saved when the field loses focus', async () => {
    const screen = await renderScreen();
    const field = control(screen, 'SwiftUITextField');

    await fireEvent(field, 'textChange', 'You are a pirate.');
    expect(getAppState().assistantConfig).toBeUndefined();

    await fireEvent(field, 'focusChange', false);
    expect(getAppState().assistantConfig).toEqual({
      ...DEFAULT_ASSISTANT_CONFIG,
      systemPrompt: 'You are a pirate.',
    });
  });

  describe('with a transcription model in use', () => {
    beforeEach(() => {
      mockUseSlotModel.mockReturnValue(
        buildModel(11, {
          pipeline: ModelPipeline.speechToText,
          family: 'Whisper',
        }),
      );
    });

    test('picking a language persists its Whisper code, Automatic clears it', async () => {
      const screen = await renderScreen();
      const picker = control(
        screen,
        'Picker',
        'screens.customizeAssistant.sttLanguage',
      );

      await fireEvent(picker, 'selectionChange', 'da');
      expect(getAppState().assistantConfig?.sttLanguage).toBe('da');

      await fireEvent(picker, 'selectionChange', '');
      expect(getAppState().assistantConfig?.sttLanguage).toBeUndefined();
    });
  });
});
