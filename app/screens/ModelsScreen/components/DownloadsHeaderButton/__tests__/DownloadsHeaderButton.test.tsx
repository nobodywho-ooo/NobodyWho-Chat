import React from 'react';
import { fireEvent, render } from '@testing-library/react-native';

import { mockUseModelDownloads } from 'jest/mock/hooks';
import { buildModel } from 'jest/factories/model';

import { DownloadsHeaderButton } from '../DownloadsHeaderButton';

const downloadOf = (id: number, sizeGB: number, progress: number) => {
  const model = buildModel(id, {
    parts: [
      {
        url: `https://example.com/${id}.gguf`,
        fileName: `${id}.gguf`,
        type: 'chat-model',
        path: '',
        sizeGB,
      },
    ],
  });
  return {
    model,
    partsProgress: model.parts.map(part => ({ ...part, progress })),
  };
};

beforeEach(() => {
  mockUseModelDownloads.mockReturnValue({
    downloads: [downloadOf(1, 1, 1), downloadOf(2, 3, 0)],
    loading: false,
  });
});

test('counts the downloads and fills the ring with their overall progress', async () => {
  const screen = await render(<DownloadsHeaderButton onPress={jest.fn()} />);

  expect(
    screen.getByTestId('downloads-header-button').props.accessibilityLabel,
  ).toBe('screens.models.downloadsInProgress');
  expect(screen.getByText('2')).toBeTruthy();

  // 1 GB of 4 GB written: a quarter of the ring is drawn.
  const ring = screen.getByTestId('downloads-progress-ring');
  expect(ring.props.strokeDashoffset / ring.props.strokeDasharray).toBeCloseTo(
    0.75,
  );
});

const arrowIcon = (screen: Awaited<ReturnType<typeof render>>) =>
  screen.container.queryAll(node => node.type === 'PlatformIcon')[0].props;

test('shows a download arrow while the downloads run', async () => {
  const screen = await render(<DownloadsHeaderButton onPress={jest.fn()} />);

  expect(arrowIcon(screen)).toEqual(
    expect.objectContaining({
      iosIconName: 'arrow.down',
      androidIconName: 'arrow_downward',
    }),
  );
});

test('shows a pause sign and says so once every download is interrupted', async () => {
  const screen = await render(
    <DownloadsHeaderButton interrupted onPress={jest.fn()} />,
  );

  expect(arrowIcon(screen)).toEqual(
    expect.objectContaining({
      iosIconName: 'pause.fill',
      androidIconName: 'pause',
    }),
  );
  expect(
    screen.getByTestId('downloads-header-button').props.accessibilityLabel,
  ).toBe('screens.models.downloadsInterrupted');
  // The ring still shows how far they got.
  const ring = screen.getByTestId('downloads-progress-ring');
  expect(ring.props.strokeDashoffset / ring.props.strokeDasharray).toBeCloseTo(
    0.75,
  );
});

test('pressing it calls onPress', async () => {
  const onPress = jest.fn();
  const screen = await render(<DownloadsHeaderButton onPress={onPress} />);

  await fireEvent.press(screen.getByTestId('downloads-header-button'));

  expect(onPress).toHaveBeenCalled();
});
