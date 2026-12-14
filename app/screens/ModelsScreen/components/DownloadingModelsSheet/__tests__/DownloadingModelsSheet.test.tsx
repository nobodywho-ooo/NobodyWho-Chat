import React from 'react';
import { render, act, fireEvent } from '@testing-library/react-native';

import { buildModel } from 'jest/factories/model';
import { ModelDownload } from 'types';

import { DownloadingModelsSheet } from '../DownloadingModelsSheet';

const buildDownload = (id: number, progress: number): ModelDownload => {
  const model = buildModel(id, {
    parts: [
      {
        url: `https://example.com/${id}.gguf`,
        fileName: `${id}.gguf`,
        type: 'model',
        path: '',
        sizeGB: 1,
      },
    ],
  });
  return {
    model,
    partsProgress: model.parts.map(part => ({ ...part, progress })),
  };
};

const renderSheet = (
  downloads: ModelDownload[],
  {
    interruptedIds = new Set(),
    onStopPress = jest.fn(),
    onResumePress = jest.fn(),
    onStopAllPress = jest.fn(),
  }: {
    interruptedIds?: ReadonlySet<number>;
    onStopPress?: jest.Mock;
    onResumePress?: jest.Mock;
    onStopAllPress?: jest.Mock;
  } = {},
) =>
  render(
    <DownloadingModelsSheet
      visible
      downloads={downloads}
      interruptedIds={interruptedIds}
      onStopPress={onStopPress}
      onResumePress={onResumePress}
      onStopAllPress={onStopAllPress}
      onClose={jest.fn()}
    />,
  );

const cards = (screen: Awaited<ReturnType<typeof renderSheet>>) =>
  screen.container.queryAll(node => node.type === 'ModelCard');

test('lists one card per download with its weighted progress', async () => {
  const downloads = [buildDownload(1, 0.25), buildDownload(2, 0.75)];
  const screen = await renderSheet(downloads);

  expect(screen.getByText('screens.models.downloadsTitle')).toBeTruthy();
  expect(cards(screen).map(card => card.props.model)).toEqual(
    downloads.map(download => download.model),
  );
  expect(cards(screen).map(card => card.props.downloadProgress)).toEqual([
    0.25, 0.75,
  ]);
});

test('pressing a downloading card invokes onStopPress with its model', async () => {
  const onStopPress = jest.fn();
  const download = buildDownload(1, 0.5);
  const screen = await renderSheet([download], { onStopPress });

  const [card] = cards(screen);
  await act(() => card.props.onPress(download.model));

  expect(onStopPress).toHaveBeenCalledWith(download.model);
});

test('marks an interrupted download, and pressing it resumes it instead of offering to stop it', async () => {
  const onStopPress = jest.fn();
  const onResumePress = jest.fn();
  const interrupted = buildDownload(1, 0.37);
  const running = buildDownload(2, 0.5);
  const screen = await renderSheet([interrupted, running], {
    interruptedIds: new Set([interrupted.model.id]),
    onStopPress,
    onResumePress,
  });

  const [interruptedCard, runningCard] = cards(screen);
  expect(interruptedCard.props.isDownloadInterrupted).toBe(true);
  expect(interruptedCard.props.downloadProgress).toBe(0.37);
  expect(runningCard.props.isDownloadInterrupted).toBe(false);

  await act(() => interruptedCard.props.onPress(interrupted.model));
  expect(onResumePress).toHaveBeenCalledWith(interrupted.model);
  expect(onStopPress).not.toHaveBeenCalled();

  await act(() => runningCard.props.onPress(running.model));
  expect(onStopPress).toHaveBeenCalledWith(running.model);
  expect(onResumePress).toHaveBeenCalledTimes(1);
});

test('the Stop button beside the title invokes onStopAllPress', async () => {
  const onStopAllPress = jest.fn();
  const screen = await renderSheet([buildDownload(1, 0.5)], { onStopAllPress });

  expect(screen.getByText('screens.models.stopAll')).toBeTruthy();
  await fireEvent.press(
    screen.getByTestId('downloading-models-sheet-stop-all'),
  );

  expect(onStopAllPress).toHaveBeenCalled();
});
