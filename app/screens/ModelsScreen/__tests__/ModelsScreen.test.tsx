import React from 'react';
import { Alert } from 'react-native';
import { render, act, fireEvent } from '@testing-library/react-native';

import {
  mockUseAppState,
  mockUseModelDownloads,
  mockUseModels,
} from 'jest/mock/hooks';
import { mockFetchResolve, mockFetchReject } from 'jest/mock/network';
import { mockGetTotalMemory } from 'jest/mock/node-modules';
import { buildModel } from 'jest/factories/model';
import { resetModelCatalogueForTests } from 'services';

import { ModelsScreen } from '../ModelsScreen';

// The Downloaded tab selects/deletes through the engine slots; only the
// native-backed handles are stubbed.
jest.mock('services', () => ({
  ...jest.requireActual('services'),
  useAiService: () => ({ slots: {} }),
}));

const GB = 1024 ** 3;

const part = (type: string, sizeGB: number) => ({
  url: `https://example.com/${type}.gguf`,
  fileName: `${type}.gguf`,
  type,
  path: '',
  sizeGB,
});

beforeEach(() => {
  resetModelCatalogueForTests();
  mockUseModels.mockReturnValue({ models: [] });
  mockUseAppState.mockReturnValue({});
  // Reset between tests so a download set in one test doesn't leak into the next.
  mockUseModelDownloads.mockReturnValue({ downloads: [], loading: false });
  mockFetchResolve([]);
  mockGetTotalMemory.mockResolvedValue(8 * GB);
});

test('2 models to download, 2 models downloaded and 1 in use', async () => {
  const downloaded = [buildModel(10), buildModel(11)];
  mockUseModels.mockReturnValue({ models: downloaded });
  mockUseAppState.mockReturnValue({ modelIdInUse: 10 });
  mockFetchResolve([buildModel(20), buildModel(21)]);

  const screen = await render(<ModelsScreen />);
  await act(async () => {});
  expect(screen.toJSON()).toMatchSnapshot();
});

test('0 models to download (network failure), 1 model downloaded and 1 in use', async () => {
  mockUseModels.mockReturnValue({ models: [buildModel(10)] });
  mockUseAppState.mockReturnValue({ modelIdInUse: 10 });
  mockFetchReject();

  const screen = await render(<ModelsScreen />);
  await act(async () => {});
  expect(screen.toJSON()).toMatchSnapshot();
});

const downloadOf = (model: ReturnType<typeof buildModel>, progress = 0) => ({
  model,
  partsProgress: model.parts.map(p => ({ ...p, progress })),
});

test('no downloads header button while nothing downloads', async () => {
  const screen = await render(<ModelsScreen />);
  await act(async () => {});

  expect(screen.queryByTestId('downloads-header-button')).toBeNull();
  expect(
    screen.container.queryAll(node => node.type === 'StackToolbar'),
  ).toHaveLength(0);
});

test('iOS shows a native downloads button counting the downloads', async () => {
  const first = buildModel(30, { parts: [part('chat-model', 1)] });
  const second = buildModel(31, { parts: [part('chat-model', 3)] });
  mockUseModelDownloads.mockReturnValue({
    downloads: [downloadOf(first, 1), downloadOf(second, 0)],
    loading: false,
  });

  const screen = await render(<ModelsScreen />);
  await act(async () => {});

  const [toolbar] = screen.container.queryAll(
    node => node.type === 'StackToolbar',
  );
  expect(toolbar.props.placement).toBe('right');
  expect(
    screen.container.queryAll(node => node.type === 'StackToolbarIcon')[0].props
      .sf,
  ).toBe('arrow.down');
  expect(
    screen.container.queryAll(node => node.type === 'StackToolbarLabel')[0]
      .props.label,
  ).toBe('screens.models.downloadsInProgress');
  expect(
    screen.container.queryAll(node => node.type === 'StackToolbarBadge')[0]
      .props.label,
  ).toBe('2');
  expect(screen.queryByTestId('downloads-header-button')).toBeNull();
});

test('the downloads sheet lists the downloads and offers to stop one', async () => {
  const downloading = buildModel(30, { parts: [part('chat-model', 1)] });
  mockUseModelDownloads.mockReturnValue({
    downloads: [downloadOf(downloading, 0.5)],
    loading: false,
  });
  const alertSpy = jest.spyOn(Alert, 'alert').mockImplementation(() => {});

  const screen = await render(<ModelsScreen />);
  await act(async () => {});

  const downloadingCards = () =>
    screen.container.queryAll(
      node =>
        node.type === 'ModelCard' && node.props.downloadProgress !== undefined,
    );

  // The downloads no longer sit above the list: only the sheet shows them.
  expect(downloadingCards()).toHaveLength(0);

  const [button] = screen.container.queryAll(
    node => node.type === 'StackToolbarButton',
  );
  await act(() => button.props.onPress());

  // Pressing a downloading card offers a two-button alert: stop the current
  // download, or cancel and keep going.
  const [card] = downloadingCards();
  await act(() => card.props.onPress(downloading));

  expect(alertSpy).toHaveBeenCalledWith(
    'screens.models.stopDownloadTitle',
    'screens.models.stopDownloadMessage',
    [
      expect.objectContaining({
        text: 'screens.models.stopDownload',
        style: 'destructive',
        onPress: expect.any(Function),
      }),
      expect.objectContaining({ text: 'common.cancel', style: 'cancel' }),
    ],
  );
  alertSpy.mockRestore();
});

test('hides models that need more RAM than the device has', async () => {
  // 8 GB total, 2 GB reserved for the OS -> 6 GB usable.
  const fits = buildModel(20, { parts: [part('chat-model', 5)] });
  const tooBig = buildModel(21, { parts: [part('chat-model', 7)] });
  mockFetchResolve([fits, tooBig]);

  const screen = await render(<ModelsScreen />);
  await act(async () => {});

  const tree = JSON.stringify(screen.toJSON());
  expect(tree).toContain('Model 20');
  expect(tree).not.toContain('Model 21');
});

test('0 models to download (network failure), 0 models downloaded and no model in use', async () => {
  mockUseModels.mockReturnValue({ models: [] });
  mockUseAppState.mockReturnValue({});
  mockFetchReject();

  const screen = await render(<ModelsScreen />);
  await act(async () => {});
  expect(screen.toJSON()).toMatchSnapshot();
});

test('the category pills switch between discover, in use and downloaded', async () => {
  const inUse = buildModel(10);
  const downloaded = buildModel(11);
  mockUseModels.mockReturnValue({ models: [inUse, downloaded] });
  mockUseAppState.mockReturnValue({ modelIdInUse: 10 });
  mockFetchResolve([buildModel(20)]);

  const screen = await render(<ModelsScreen />);
  await act(async () => {});

  const shownModels = () =>
    screen.container
      .queryAll(node => node.type === 'ModelCard')
      .map(card => card.props.model.id);

  // Discover is selected first and lists only what can still be downloaded.
  expect(shownModels()).toEqual([20]);

  await fireEvent.press(screen.getByLabelText('screens.models.inUse'));
  expect(shownModels()).toEqual([10]);

  await fireEvent.press(screen.getByLabelText('screens.models.downloaded'));
  expect(shownModels()).toEqual([10, 11]);

  await fireEvent.press(screen.getByLabelText('screens.models.discover'));
  expect(shownModels()).toEqual([20]);
});

test('in use and downloaded tabs show an empty state', async () => {
  const screen = await render(<ModelsScreen />);
  await act(async () => {});

  await fireEvent.press(screen.getByLabelText('screens.models.inUse'));
  expect(screen.getByText('screens.models.noModelInUse')).toBeTruthy();

  await fireEvent.press(screen.getByLabelText('screens.models.downloaded'));
  expect(
    screen.getByText('screens.downloadedModels.noModelDownloaded'),
  ).toBeTruthy();
});

describe('confirming a download', () => {
  const hooks = jest.requireMock('hooks');

  let startDownload: jest.Mock;
  let alertSpy: jest.SpyInstance<void, Parameters<typeof Alert.alert>>;

  beforeEach(() => {
    startDownload = jest.fn();
    alertSpy = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
    jest.spyOn(hooks, 'useModelDownloader').mockReturnValue({
      startDownload,
      promptStopDownload: jest.fn(),
    });
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  const renderAndPress = async (model: ReturnType<typeof buildModel>) => {
    mockFetchResolve([model]);
    const screen = await render(<ModelsScreen />);
    await act(async () => {});

    const [card] = screen.container.queryAll(
      node => node.type === 'ModelCard' && node.props.model.id === model.id,
    );
    await act(() => card.props.onPress(model));
    return screen;
  };

  // Presses the confirmation alert's button with the given text.
  const answerConfirm = async (text: string) => {
    const buttons = alertSpy.mock.calls.at(-1)?.[2] ?? [];
    const button = buttons.find(b => b.text === text);
    await act(async () => button?.onPress?.());
  };

  test('downloads the model once confirmed', async () => {
    const model = buildModel(20, { parts: [part('chat-model', 1)] });
    await renderAndPress(model);

    expect(startDownload).not.toHaveBeenCalled();
    expect(alertSpy).toHaveBeenCalledWith(
      'screens.models.confirmDownloadTitle',
      'screens.models.confirmDownloadMessage',
      expect.any(Array),
    );
    await answerConfirm('screens.models.confirmDownload');

    expect(startDownload).toHaveBeenCalledWith(model);
  });

  test('cancelling the confirmation does not download', async () => {
    const model = buildModel(20, { parts: [part('chat-model', 1)] });
    await renderAndPress(model);
    await answerConfirm('common.cancel');

    expect(startDownload).not.toHaveBeenCalled();
  });
});

test('the downloads sheet Stop button offers to stop every download', async () => {
  const first = buildModel(30, { parts: [part('chat-model', 1)] });
  const second = buildModel(31, { parts: [part('chat-model', 1)] });
  mockUseModelDownloads.mockReturnValue({
    downloads: [downloadOf(first, 0.5), downloadOf(second, 0.2)],
    loading: false,
  });
  const alertSpy = jest.spyOn(Alert, 'alert').mockImplementation(() => {});

  const screen = await render(<ModelsScreen />);
  await act(async () => {});

  const [button] = screen.container.queryAll(
    node => node.type === 'StackToolbarButton',
  );
  await act(() => button.props.onPress());
  await fireEvent.press(
    screen.getByTestId('downloading-models-sheet-stop-all'),
  );

  expect(alertSpy).toHaveBeenCalledWith(
    'screens.models.stopDownloadTitle',
    'screens.models.stopDownloadMessage',
    [
      expect.objectContaining({
        text: 'screens.models.stopDownload',
        style: 'destructive',
      }),
      expect.objectContaining({ text: 'common.cancel', style: 'cancel' }),
    ],
  );
  alertSpy.mockRestore();
});

describe('an interrupted download', () => {
  const hooks = jest.requireMock('hooks');

  const interrupted = buildModel(30, { parts: [part('chat-model', 1)] });
  const running = buildModel(31, { parts: [part('chat-model', 1)] });

  let retryDownload: jest.Mock;
  let promptStopDownload: jest.Mock;

  beforeEach(() => {
    retryDownload = jest.fn();
    promptStopDownload = jest.fn();
    jest.spyOn(hooks, 'useModelDownloader').mockReturnValue({
      startDownload: jest.fn(),
      promptStopDownload,
      promptStopDownloads: jest.fn(),
      retryDownload,
    });
    jest.spyOn(hooks, 'useHasResumedAtLaunch').mockReturnValue(true);
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  const renderWith = async (
    downloads: ReturnType<typeof downloadOf>[],
    activeIds: number[],
  ) => {
    mockUseModelDownloads.mockReturnValue({ downloads, loading: false });
    jest
      .spyOn(hooks, 'useActiveDownloadIds')
      .mockReturnValue(new Set(activeIds));

    const screen = await render(<ModelsScreen />);
    await act(async () => {});
    return screen;
  };

  const toolbar = (screen: Awaited<ReturnType<typeof renderWith>>) => {
    const only = (type: string) =>
      screen.container.queryAll(node => node.type === type)[0].props;
    return {
      icon: only('StackToolbarIcon').sf,
      label: only('StackToolbarLabel').label,
      open: () => act(() => only('StackToolbarButton').onPress()),
    };
  };

  const sheetCards = (screen: Awaited<ReturnType<typeof renderWith>>) =>
    screen.container.queryAll(
      node =>
        node.type === 'ModelCard' && node.props.downloadProgress !== undefined,
    );

  test('pauses the downloads button once every download is interrupted', async () => {
    const screen = await renderWith([downloadOf(interrupted, 0.37)], []);

    expect(toolbar(screen).icon).toBe('pause.fill');
    expect(toolbar(screen).label).toBe('screens.models.downloadsInterrupted');
  });

  test('keeps the downloads button running while one download still runs', async () => {
    const screen = await renderWith(
      [downloadOf(interrupted, 0.37), downloadOf(running, 0.5)],
      [running.id],
    );

    expect(toolbar(screen).icon).toBe('arrow.down');
    expect(toolbar(screen).label).toBe('screens.models.downloadsInProgress');
  });

  test('the sheet resumes an interrupted download and offers to stop a running one', async () => {
    const screen = await renderWith(
      [downloadOf(interrupted, 0.37), downloadOf(running, 0.5)],
      [running.id],
    );
    await toolbar(screen).open();

    const [interruptedCard, runningCard] = sheetCards(screen);
    expect(interruptedCard.props.isDownloadInterrupted).toBe(true);
    expect(runningCard.props.isDownloadInterrupted).toBe(false);

    await act(() => interruptedCard.props.onPress(interrupted));
    expect(retryDownload).toHaveBeenCalledWith(interrupted);
    expect(promptStopDownload).not.toHaveBeenCalled();

    await act(() => runningCard.props.onPress(running));
    expect(promptStopDownload).toHaveBeenCalledWith(running);
  });

  test('counts no download as interrupted before the launch resume has run', async () => {
    jest.spyOn(hooks, 'useHasResumedAtLaunch').mockReturnValue(false);
    const screen = await renderWith([downloadOf(interrupted, 0.37)], []);

    expect(toolbar(screen).icon).toBe('arrow.down');
    await toolbar(screen).open();
    expect(sheetCards(screen)[0].props.isDownloadInterrupted).toBe(false);
  });
});
