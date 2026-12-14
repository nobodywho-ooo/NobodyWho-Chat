import React from 'react';
import { render, waitFor } from '@testing-library/react-native';
import { mockGetTotalMemory } from 'jest/mock/node-modules';
import { resetModelCatalogueForTests } from 'services';
import { lightColors } from 'style';
import { APPLE_FOUNDATION_MODEL_ID, Model, ModelPipeline } from 'types';

import { ModelCard } from '../ModelCard';

jest.unmock('../ModelCard');

// The device RAM is read once and kept: start every test without it.
beforeEach(() => resetModelCatalogueForTests());

const mockModel: Model = {
  id: 1,
  name: 'Qwen3 4B Q4 K M',
  sizeGB: 2.5,
  parameterCountBillions: 4,
  author: 'Qwen',
  family: 'Qwen3',
  thinking: true,
  toolCalling: true,
  huggingfaceUrl: 'https://huggingface.co/Qwen/Qwen3-4B-GGUF',
  parts: [
    {
      url: 'https://huggingface.co/NobodyWho/Qwen_Qwen3-4B-GGUF/resolve/main/Qwen_Qwen3-4B-Q4_K_M.gguf',
      fileName: 'Qwen_Qwen3-4B-Q4_K_M.gguf',
      type: 'model',
      path: '',
      sizeGB: 2.5,
    },
  ],
  pipeline: ModelPipeline.textGeneration,
  tags: ['Multilingual'],
  languages: ['English', 'Arabic', 'Chinese', 'French'],
  supportedFileFormat: [],
};

test('renders correctly ModelCard', async () => {
  const tree = (await render(<ModelCard model={mockModel} />)).toJSON();
  expect(tree).toMatchSnapshot();
});

test('centers the logo in a box stretched to the name and pipeline rows', async () => {
  const screen = await render(<ModelCard model={mockModel} />);

  const [logo] = screen.container.queryAll(node => node.type === 'SvgMock');
  expect(logo.props).toEqual(
    expect.objectContaining({ width: 28, height: 28 }),
  );
  expect(logo.parent).toHaveStyle({
    alignSelf: 'stretch',
    justifyContent: 'center',
  });
});

test('labels a sub-million parameter count in thousands', async () => {
  // A voice-detection model is ~300K parameters; the millions-only label used
  // to flatten every one of them to "(0M)".
  const { getByText } = await render(
    <ModelCard
      model={{
        ...mockModel,
        parameterCountBillions: 0.000309,
        pipeline: ModelPipeline.voiceActivityDetection,
      }}
    />,
  );

  expect(getByText('(309K)')).toBeTruthy();
});

test('drops the parameter label for a model with no known count', async () => {
  const { queryByText } = await render(
    <ModelCard model={{ ...mockModel, parameterCountBillions: 0 }} />,
  );

  expect(queryByText('(0M)')).toBeNull();
  expect(queryByText('(0K)')).toBeNull();
});

test('renders correctly ModelCard when model is downloading', async () => {
  const tree = (
    await render(<ModelCard model={mockModel} downloadProgress={0.4} />)
  ).toJSON();
  expect(tree).toMatchSnapshot();
});

const actionIcon = (screen: Awaited<ReturnType<typeof render>>) =>
  screen.container.queryAll(node => node.type === 'PlatformIcon').at(-1)?.props;

test('marks an interrupted download and offers to resume it', async () => {
  const screen = await render(
    <ModelCard
      model={mockModel}
      downloadProgress={0.37}
      isDownloadInterrupted
    />,
  );

  expect(
    screen.getByText('components.modelCard.downloadInterrupted'),
  ).toBeTruthy();
  expect(screen.getByText('37%')).toBeTruthy();
  expect(actionIcon(screen)).toEqual(
    expect.objectContaining({
      iosIconName: 'play.circle',
      androidIconName: 'play_circle',
    }),
  );
  expect(
    screen.getByLabelText(
      'Qwen3 4B Q4 K M, components.modelCard.downloadInterrupted',
    ),
  ).toBeTruthy();
});

test('a running download is not marked interrupted', async () => {
  const screen = await render(
    <ModelCard model={mockModel} downloadProgress={0.37} />,
  );

  expect(
    screen.queryByText('components.modelCard.downloadInterrupted'),
  ).toBeNull();
  expect(actionIcon(screen)).toEqual(
    expect.objectContaining({
      iosIconName: 'arrow.down.circle.dotted',
      androidIconName: 'downloading',
    }),
  );
  expect(screen.getByLabelText('Qwen3 4B Q4 K M')).toBeTruthy();
});

test('renders correctly ModelCard when model is downloaded', async () => {
  const tree = (
    await render(<ModelCard model={mockModel} isDownloaded />)
  ).toJSON();
  expect(tree).toMatchSnapshot();
});

test('renders correctly ModelCard when model is selected', async () => {
  const tree = (
    await render(<ModelCard model={mockModel} isSelected />)
  ).toJSON();
  expect(tree).toMatchSnapshot();
});

const HEAVY_PROCESSING_LABEL = 'components.modelCard.heavyProcessing';

test('shows a heavy processing tag when the model size is above 2 GB', async () => {
  const bigModel: Model = { ...mockModel, sizeGB: 2.5 };
  const { getAllByText } = await render(<ModelCard model={bigModel} />);

  expect(getAllByText(HEAVY_PROCESSING_LABEL)).toHaveLength(1);
});

test('does not show a heavy processing tag on a 12 GB phone', async () => {
  // A "12 GB" phone reports ~10.9 GB.
  mockGetTotalMemory.mockResolvedValueOnce(10.9 * 1024 ** 3);
  const bigModel: Model = { ...mockModel, sizeGB: 2.5 };
  const { queryByText } = await render(<ModelCard model={bigModel} />);

  await waitFor(() => expect(queryByText(HEAVY_PROCESSING_LABEL)).toBeNull());
});

test('does not show a heavy processing tag when the model size is 2 GB or below', async () => {
  const smallModel: Model = { ...mockModel, sizeGB: 2 };
  const { queryByText } = await render(<ModelCard model={smallModel} />);

  expect(queryByText(HEAVY_PROCESSING_LABEL)).toBeNull();
});

// The warning colour used to be picked by matching the English label, so it
// went missing the moment the tag was translated. It rides on the variant now.
test('marks the heavy processing tag as a warning rather than relying on its text', async () => {
  const bigModel: Model = { ...mockModel, sizeGB: 2.5 };
  const { getByText } = await render(<ModelCard model={bigModel} />);

  expect(getByText(HEAVY_PROCESSING_LABEL)).toHaveStyle({
    color: lightColors.warningContent,
  });
});

test('shows a built-in tag instead of a size for a system model', async () => {
  const { getByText, queryByText } = await render(
    <ModelCard
      isDownloaded
      model={{
        ...mockModel,
        id: APPLE_FOUNDATION_MODEL_ID,
        sizeGB: 0,
        parts: [],
      }}
    />,
  );

  expect(getByText('components.modelCard.builtIn')).toBeTruthy();
  expect(queryByText('0 MB')).toBeNull();
});
