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
    onStopPress = jest.fn(),
    onStopAllPress = jest.fn(),
  }: { onStopPress?: jest.Mock; onStopAllPress?: jest.Mock } = {},
) =>
  render(
    <DownloadingModelsSheet
      visible
      downloads={downloads}
      onStopPress={onStopPress}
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

test('the Stop button beside the title invokes onStopAllPress', async () => {
  const onStopAllPress = jest.fn();
  const screen = await renderSheet([buildDownload(1, 0.5)], { onStopAllPress });

  expect(screen.getByText('screens.models.stopAll')).toBeTruthy();
  await fireEvent.press(
    screen.getByTestId('downloading-models-sheet-stop-all'),
  );

  expect(onStopAllPress).toHaveBeenCalled();
});
