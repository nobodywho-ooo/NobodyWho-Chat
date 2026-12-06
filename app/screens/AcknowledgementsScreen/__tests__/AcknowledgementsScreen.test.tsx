import React from 'react';
import { Linking, Platform } from 'react-native';
import {
  render,
  fireEvent,
  screen,
  waitFor,
} from '@testing-library/react-native';

import { AcknowledgementsScreen } from '../AcknowledgementsScreen';

const licences = [
  {
    id: 25,
    modelName: 'LFM2.5',
    licenceType: 'LFM Open License v1.0',
    url: 'https://huggingface.co/LiquidAI/LFM2.5-2.6B/blob/main/LICENSE',
  },
  {
    id: 12,
    modelName: 'Silero VAD',
    licenceType: 'MIT',
    url: 'https://huggingface.co/onnx-community/silero-vad/blob/main/LICENSE',
  },
];

const mockFetch = (implementation: () => Promise<unknown>) => {
  const fetchMock = jest.fn(implementation);
  globalThis.fetch = fetchMock as unknown as typeof fetch;
  return fetchMock;
};

// ListItem and Button are host mocks in tests: find them by their title prop.
const byTitle = (title: string) =>
  screen.container.queryAll(node => node.props.title === title)[0];

const findRow = async (title: string) => {
  await screen.findByText('screens.acknowledgements.models');
  await waitFor(() => expect(byTitle(title)).toBeTruthy());
  return byTitle(title);
};

const respondWith = (body: unknown) =>
  mockFetch(async () => ({ ok: true, json: async () => body }));

describe('on Android', () => {
  beforeEach(() => {
    jest.replaceProperty(Platform, 'OS', 'android');
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  test('lists the model licences first, then the others', async () => {
    respondWith(licences);
    await render(<AcknowledgementsScreen />);

    await findRow('LFM2.5');
    const texts = screen.container
      .queryAll(
        node =>
          typeof node.props.title === 'string' ||
          typeof node.props.children === 'string',
      )
      .map(node => node.props.title ?? node.props.children);
    const order = [
      'screens.acknowledgements.models',
      'LFM2.5',
      'Silero VAD',
      'screens.acknowledgements.others',
      'screens.acknowledgements.webSearch',
      'screens.acknowledgements.searchProviders',
      'DuckDuckGo',
      'Brave Search',
      'Mojeek',
    ].map(text => texts.indexOf(text));

    expect(order).not.toContain(-1);
    expect([...order].sort((a, b) => a - b)).toEqual(order);
    expect(byTitle('LFM2.5').props.subtitle).toBe('LFM Open License v1.0');
  });

  test('pressing a model licence opens its url', async () => {
    respondWith(licences);
    const openURL = jest.spyOn(Linking, 'openURL').mockResolvedValue(undefined);
    await render(<AcknowledgementsScreen />);

    await fireEvent.press(await findRow('Silero VAD'));

    expect(openURL).toHaveBeenCalledWith(licences[1].url);
    openURL.mockRestore();
  });

  test('pressing the web search licence opens the Private Mind licence', async () => {
    respondWith(licences);
    const openURL = jest.spyOn(Linking, 'openURL').mockResolvedValue(undefined);
    await render(<AcknowledgementsScreen />);

    await fireEvent.press(await findRow('screens.acknowledgements.webSearch'));

    expect(openURL).toHaveBeenCalledWith(
      'https://github.com/software-mansion-labs/private-mind/blob/main/LICENSE',
    );
    openURL.mockRestore();
  });

  test('keeps the other licences and offers a retry when the models fail', async () => {
    const fetchMock = mockFetch(async () => ({ ok: false, status: 500 }));
    await render(<AcknowledgementsScreen />);

    expect(
      await screen.findByText('screens.acknowledgements.loadFailed'),
    ).toBeTruthy();
    expect(byTitle('screens.acknowledgements.webSearch')).toBeTruthy();

    fetchMock.mockImplementation(async () => ({
      ok: true,
      json: async () => licences,
    }));
    await fireEvent.press(byTitle('common.retry'));

    expect(await findRow('LFM2.5')).toBeTruthy();
    expect(
      screen.queryByText('screens.acknowledgements.loadFailed'),
    ).toBeNull();
  });

  test('credits the web search providers, opening their terms as external links', async () => {
    respondWith(licences);
    const openURL = jest.spyOn(Linking, 'openURL').mockResolvedValue(undefined);
    await render(<AcknowledgementsScreen />);

    const duckDuckGo = await findRow('DuckDuckGo');
    expect(duckDuckGo.props.subtitle).toBe(
      'screens.acknowledgements.searchResultsAndIcons',
    );
    expect(duckDuckGo.props.external).toBe(true);
    expect(byTitle('LFM2.5').props.external).toBe(true);

    await fireEvent.press(duckDuckGo);

    expect(openURL).toHaveBeenCalledWith('https://duckduckgo.com/terms');
    openURL.mockRestore();
  });
});

describe('on iOS', () => {
  test('lists each group in its own section, licence types as row values', async () => {
    respondWith(licences);
    await render(<AcknowledgementsScreen />);

    await findRow('LFM2.5');
    const sections = screen.container.queryAll(node => node.type === 'Section');
    expect(sections).toHaveLength(3);
    expect(screen.getByText('LFM Open License v1.0')).toBeTruthy();
    expect(
      screen.queryByText('screens.acknowledgements.searchResultsAndIcons'),
    ).toBeNull();
  });

  test('pressing a licence opens its url', async () => {
    respondWith(licences);
    const openURL = jest.spyOn(Linking, 'openURL').mockResolvedValue(undefined);
    await render(<AcknowledgementsScreen />);

    await fireEvent.press(await findRow('Silero VAD'));

    expect(openURL).toHaveBeenCalledWith(licences[1].url);
    openURL.mockRestore();
  });

  test('offers a retry when the models fail', async () => {
    const fetchMock = mockFetch(async () => ({ ok: false, status: 500 }));
    await render(<AcknowledgementsScreen />);

    expect(
      await screen.findByText('screens.acknowledgements.loadFailed'),
    ).toBeTruthy();

    fetchMock.mockImplementation(async () => ({
      ok: true,
      json: async () => licences,
    }));
    const [retry] = screen.container.queryAll(
      node => node.props.label === 'common.retry',
    );
    await fireEvent.press(retry);

    expect(await findRow('LFM2.5')).toBeTruthy();
  });
});
