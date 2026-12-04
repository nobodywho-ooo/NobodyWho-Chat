import React from 'react';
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

test('renders correctly CustomizeAssistantScreen', async () => {
  const screen = await renderScreen();
  expect(screen.toJSON()).toMatchSnapshot();
});

test('toggling thinking persists the config', async () => {
  const screen = await renderScreen();

  const [thinkingSwitch] = screen.getAllByRole('switch');
  await fireEvent(thinkingSwitch, 'valueChange', false);

  expect(getAppState().assistantConfig).toEqual({
    ...DEFAULT_ASSISTANT_CONFIG,
    thinking: false,
  });
});

test('toggling tool calling persists the config', async () => {
  const screen = await renderScreen();

  const [, toolCallingSwitch] = screen.getAllByRole('switch');
  await fireEvent(toolCallingSwitch, 'valueChange', false);

  expect(getAppState().assistantConfig).toEqual({
    ...DEFAULT_ASSISTANT_CONFIG,
    toolCalling: false,
  });
});

test('message starters are off by default, and toggling persists the config', async () => {
  const screen = await renderScreen();

  const startersSwitch = screen.getByTestId('message-starters-switch');
  expect(startersSwitch.props.value).toBe(false);

  await fireEvent(startersSwitch, 'valueChange', true);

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

  // One press moves exactly one step off the default.
  await fireEvent.press(plus);
  expect(getAppState().assistantConfig?.contextSize).toBe(
    DEFAULT_ASSISTANT_CONFIG.contextSize + TOKENS_STEP,
  );

  // Walking the rest of the way up lands on the ceiling, and the press past it
  // is inert — the default no longer sits at the maximum, so this is the only
  // thing actually covering the upper clamp.
  const upPresses =
    (TOKENS_MAX - DEFAULT_ASSISTANT_CONFIG.contextSize) / TOKENS_STEP;
  for (let i = 1; i < upPresses; i++) {
    await fireEvent.press(plus);
  }
  expect(getAppState().assistantConfig?.contextSize).toBe(TOKENS_MAX);

  await fireEvent.press(plus);
  expect(getAppState().assistantConfig?.contextSize).toBe(TOKENS_MAX);

  // And back down to the floor, where the decrease button is likewise inert.
  const downPresses = (TOKENS_MAX - TOKENS_MIN) / TOKENS_STEP;
  for (let i = 0; i < downPresses; i++) {
    await fireEvent.press(minus);
  }
  expect(getAppState().assistantConfig?.contextSize).toBe(TOKENS_MIN);

  await fireEvent.press(minus);
  expect(getAppState().assistantConfig?.contextSize).toBe(TOKENS_MIN);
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
      screen.getByLabelText('screens.customizeAssistant.sttLanguageAutomatic'),
    );

    expect(getAppState().assistantConfig?.sttLanguage).toBeUndefined();
  });
});
