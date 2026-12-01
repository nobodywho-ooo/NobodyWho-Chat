import React from 'react';
import { Alert } from 'react-native';
import {
  render,
  act,
  waitFor,
  type RenderResult,
} from '@testing-library/react-native';
import type { Model } from 'types';

import { getDocumentPathsByModelId } from 'repositories';
import { deleteMessageDocuments } from 'helpers';
import { mockSetAppState } from 'jest/mock/database';
import { mockUseAppState, mockUseModels } from 'jest/mock/hooks';
import {
  mockGoBack,
  mockSetOptions,
  mockUseLocalSearchParams,
} from 'jest/mock/node-modules';
import { buildModel } from 'jest/factories/model';

import { DownloadedModelsScreen } from '../DownloadedModelsScreen';

// The screen stops any in-flight generation before switching models; expose the
// chat ref so that can be asserted. Deleting the selected voice model also
// disposes the TTS engine before its files go away.
const mockStopGeneration = jest.fn();
const mockDisposeTts = jest.fn();
const mockDisposeStt = jest.fn();
const mockDisposeVad = jest.fn();
const mockDisposeChat = jest.fn();
const mockChat = { current: { stopGeneration: mockStopGeneration } };
const mockSlots = {
  chat: { ref: mockChat, dispose: mockDisposeChat },
  tts: { ref: { current: undefined }, dispose: mockDisposeTts },
  stt: { ref: { current: undefined }, dispose: mockDisposeStt },
  vad: { ref: { current: undefined }, dispose: mockDisposeVad },
};
// Only the native-backed engine handles are stubbed; the selection helpers
// (which slot a pipeline takes, what a delete has to release) are real logic
// this screen is the main caller of, so they stay unmocked.
jest.mock('services', () => ({
  ...jest.requireActual('services'),
  useAiService: () => ({ slots: mockSlots }),
}));

// Deleting a model also clears any message attachments that belonged to its
// conversations. Stub the lookup + delete so the cleanup wiring can be asserted
// (the underlying query/fs behaviour is covered in their own unit tests).
jest.mock('repositories', () => ({
  ...jest.requireActual('repositories'),
  getDocumentPathsByModelId: jest.fn(),
}));
jest.mock('helpers', () => ({
  ...jest.requireActual('helpers'),
  deleteMessageDocuments: jest.fn(),
}));
const mockGetDocumentPaths = getDocumentPathsByModelId as jest.Mock;
const mockDeleteMessageDocuments = deleteMessageDocuments as jest.Mock;

const getCard = (screen: RenderResult, model: Model) => {
  const [card] = screen.container.queryAll(node => node.props.model === model);
  return card;
};

// iOS: the delete toggle is a native header item (Stack.Toolbar, rendered as
// host elements by the expo-router mock).
const headerButtons = (screen: RenderResult) =>
  screen.container.queryAll(node => node.type === 'StackToolbarButton');

const headerToggle = (screen: RenderResult) => headerButtons(screen)[0];

beforeEach(() => {
  mockUseModels.mockReturnValue({ models: [] });
  mockUseAppState.mockReturnValue({});
  mockUseLocalSearchParams.mockReturnValue({ canDelete: 'true' });
  mockSetAppState.mockClear();
  mockSetOptions.mockClear();
  mockStopGeneration.mockClear();
  mockDisposeTts.mockClear();
  mockDisposeChat.mockClear();
  mockGoBack.mockClear();
  mockChat.current = { stopGeneration: mockStopGeneration };
  mockGetDocumentPaths.mockReset().mockResolvedValue([]);
  mockDeleteMessageDocuments.mockReset().mockResolvedValue(undefined);
});

test('renders correctly ModelsScreen when empty', async () => {
  const screen = await render(<DownloadedModelsScreen />);
  expect(screen.toJSON()).toMatchSnapshot();
});

test('renders downloaded models with one selected', async () => {
  mockUseModels.mockReturnValue({ models: [buildModel(1), buildModel(2)] });
  mockUseAppState.mockReturnValue({ modelIdInUse: 2 });

  const screen = await render(<DownloadedModelsScreen />);
  expect(screen.toJSON()).toMatchSnapshot();
});

test('lists chat models first, then each other kind under its own title', async () => {
  const { ModelPipeline } = jest.requireActual('types');
  const models = [
    buildModel(1, { pipeline: ModelPipeline.speechToText }),
    buildModel(2),
    buildModel(3, { pipeline: ModelPipeline.textToSpeech }),
    buildModel(4, { pipeline: ModelPipeline.imageTextToText }),
  ];
  mockUseModels.mockReturnValue({ models });
  const titles = ['Text generation', 'Text to Speech', 'Speech to Text'];

  const screen = await render(<DownloadedModelsScreen />);

  const order = screen.container
    .queryAll(
      node =>
        node.props.model !== undefined || titles.includes(node.props.children),
    )
    .map(node => node.props.model?.id ?? node.props.children);
  expect(order).toEqual([
    'Text generation',
    2,
    4,
    'Text to Speech',
    3,
    'Speech to Text',
    1,
  ]);
});

test('pressing a model puts it in use, clear the conversation', async () => {
  const models = [buildModel(1), buildModel(2)];
  mockUseModels.mockReturnValue({ models });
  mockUseAppState.mockReturnValue({ modelIdInUse: 1 });

  const screen = await render(<DownloadedModelsScreen />);
  await act(() => getCard(screen, models[1]).props.onPress(models[1]));

  // Streaming is stopped before the model switch tears down the chat.
  expect(mockStopGeneration).toHaveBeenCalled();
  expect(mockSetAppState).toHaveBeenCalledWith({
    modelIdInUse: 2,
    conversationIdInUse: undefined,
  });
  // Selecting a model deliberately does NOT dismiss the screen: each slot has
  // its own model, so the user picks a chat model and a voice in one visit and
  // leaves by the header's back button. Pinned here because re-adding the
  // goBack() this screen used to call would silently undo that.
  expect(mockGoBack).not.toHaveBeenCalled();
});

test('pressing the already-in-use model does not switch', async () => {
  const models = [buildModel(1), buildModel(2)];
  mockUseModels.mockReturnValue({ models });
  mockUseAppState.mockReturnValue({ modelIdInUse: 2 });

  const screen = await render(<DownloadedModelsScreen />);
  await act(() => getCard(screen, models[1]).props.onPress(models[1]));

  expect(mockSetAppState).not.toHaveBeenCalled();
});

test('delete mode: confirming the alert deletes the in-use model and clears it from use', async () => {
  const alertSpy = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
  const models = [buildModel(1), buildModel(2)];
  mockUseModels.mockReturnValue({ models });
  mockUseAppState.mockReturnValue({ modelIdInUse: 2 });
  mockGetDocumentPaths.mockResolvedValue(['a.png', 'b.mp3']);

  const screen = await render(<DownloadedModelsScreen />);

  // The delete toggle lives in the header, as a native bar item on iOS.
  expect(headerToggle(screen).props.icon).toBe('trash');
  await act(() => headerToggle(screen).props.onPress());
  expect(headerToggle(screen).props.icon).toBe('xmark');

  // In delete mode, pressing a model prompts for confirmation rather than
  // deleting outright.
  const card = getCard(screen, models[1]);
  expect(card.props.deleteMode).toBe(true);
  await act(() => card.props.onPress(models[1]));

  expect(alertSpy).toHaveBeenCalled();
  expect(mockSetAppState).not.toHaveBeenCalled();

  // Tapping the destructive confirm button performs the deletion.
  const buttons = alertSpy.mock.calls.at(-1)![2]!;
  const confirm = buttons.find(button => button.style === 'destructive')!;
  await act(async () => {
    confirm.onPress?.();
  });

  await waitFor(() =>
    expect(mockSetAppState).toHaveBeenCalledWith({
      modelIdInUse: undefined,
      conversationIdInUse: undefined,
    }),
  );

  // Deleting the in-use chat model tears down its loaded chat.
  expect(mockDisposeChat).toHaveBeenCalled();

  // The deleted model's attachment files are looked up and cleaned up too, so
  // they don't outlive the conversations that referenced them.
  expect(mockGetDocumentPaths).toHaveBeenCalledWith(2);
  expect(mockDeleteMessageDocuments).toHaveBeenCalledWith(['a.png', 'b.mp3']);
  alertSpy.mockRestore();
});

test('a failed attachment cleanup still releases the deleted chat model', async () => {
  // The model row is gone by then, so leaving modelIdInUse pointing at it makes
  // every later conversation insert fail its foreign key for the rest of the
  // session (app state is a separate store — nothing cascades into it, and only
  // the next launch sweeps stale ids). Nothing may sit between the row delete
  // and this release.
  const alertSpy = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
  const models = [buildModel(1), buildModel(2)];
  mockUseModels.mockReturnValue({ models });
  mockUseAppState.mockReturnValue({ modelIdInUse: 2 });
  mockGetDocumentPaths.mockResolvedValue(['a.png']);
  mockDeleteMessageDocuments.mockRejectedValue(new Error('unlink failed'));

  const screen = await render(<DownloadedModelsScreen />);
  await act(() => headerToggle(screen).props.onPress());
  await act(() => getCard(screen, models[1]).props.onPress(models[1]));

  const buttons = alertSpy.mock.calls.at(-1)![2]!;
  await act(async () => {
    buttons.find(button => button.style === 'destructive')!.onPress?.();
  });

  await waitFor(() =>
    expect(mockSetAppState).toHaveBeenCalledWith({
      modelIdInUse: undefined,
      conversationIdInUse: undefined,
    }),
  );

  alertSpy.mockRestore();
});

test('without canDelete (drawer entry) deletion is unavailable', async () => {
  const alertSpy = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
  mockUseLocalSearchParams.mockReturnValue({ canDelete: 'false' });
  const models = [buildModel(1), buildModel(2)];
  mockUseModels.mockReturnValue({ models });
  mockUseAppState.mockReturnValue({ modelIdInUse: 1 });

  const screen = await render(<DownloadedModelsScreen />);

  // Pressing a model just selects it, with no confirmation alert. (Done before
  // rendering the header below, since a second render tree breaks fireEvent.)
  await act(() => getCard(screen, models[1]).props.onPress(models[1]));
  expect(alertSpy).not.toHaveBeenCalled();
  expect(mockSetAppState).toHaveBeenCalledWith({
    modelIdInUse: 2,
    conversationIdInUse: undefined,
  });

  // No header-right button at all (an empty one would still show a glass pill).
  expect(headerButtons(screen)).toHaveLength(0);
  expect(mockSetOptions).not.toHaveBeenCalled();

  alertSpy.mockRestore();
});

test('pressing a TTS model selects it as the voice — never as the chat model', async () => {
  const { ModelPipeline } = jest.requireActual('types');
  const models = [
    buildModel(1),
    buildModel(7, { pipeline: ModelPipeline.textToSpeech }),
  ];
  mockUseModels.mockReturnValue({ models });
  mockUseAppState.mockReturnValue({ modelIdInUse: 1 });

  const screen = await render(<DownloadedModelsScreen />);
  await act(() => getCard(screen, models[1]).props.onPress(models[1]));

  expect(mockSetAppState).toHaveBeenCalledWith(
    expect.objectContaining({ ttsModelIdInUse: 7 }),
  );
  expect(mockSetAppState).not.toHaveBeenCalledWith(
    expect.objectContaining({ modelIdInUse: 7 }),
  );
  // Selecting a voice doesn't touch the running chat.
  expect(mockStopGeneration).not.toHaveBeenCalled();
});

test('the checkmark reflects each pipeline against its own in-use slot', async () => {
  const { ModelPipeline } = jest.requireActual('types');
  const models = [
    buildModel(1),
    buildModel(7, { pipeline: ModelPipeline.textToSpeech }),
  ];
  mockUseModels.mockReturnValue({ models });
  // Chat slot points at 1, voice slot at 7 — both cards show as selected.
  mockUseAppState.mockReturnValue({ modelIdInUse: 1, ttsModelIdInUse: 7 });

  const screen = await render(<DownloadedModelsScreen />);
  expect(getCard(screen, models[0]).props.isSelected).toBe(true);
  expect(getCard(screen, models[1]).props.isSelected).toBe(true);
});

test('deleting the selected voice model disposes the engine and clears the slot', async () => {
  const { ModelPipeline } = jest.requireActual('types');
  const alertSpy = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
  const models = [
    buildModel(1),
    buildModel(7, { pipeline: ModelPipeline.textToSpeech }),
  ];
  mockUseModels.mockReturnValue({ models });
  mockUseAppState.mockReturnValue({ modelIdInUse: 1, ttsModelIdInUse: 7 });

  const screen = await render(<DownloadedModelsScreen />);
  await act(() => headerToggle(screen).props.onPress());
  await act(() => getCard(screen, models[1]).props.onPress(models[1]));

  const buttons = alertSpy.mock.calls.at(-1)![2]!;
  const confirm = buttons.find(button => button.style === 'destructive')!;
  await act(async () => {
    confirm.onPress?.();
  });

  await waitFor(() =>
    expect(mockSetAppState).toHaveBeenCalledWith({
      ttsModelIdInUse: undefined,
    }),
  );
  // The engine teardown is enqueued before the files are removed.
  expect(mockDisposeTts).toHaveBeenCalled();
  // The chat slot is untouched.
  expect(mockSetAppState).not.toHaveBeenCalledWith(
    expect.objectContaining({ modelIdInUse: undefined }),
  );
  alertSpy.mockRestore();
});
