import React from 'react';
import { fireEvent, render } from '@testing-library/react-native';
import { EnrichedMarkdownText } from 'react-native-enriched-markdown';
import { StreamdownText } from 'react-native-streamdown';

import { ThinkingBlock } from '../AssistantMessage/ThinkingBlock';
import { PREVIEW_TAIL_CHARS } from '../AssistantMessage/thinkingPreview';

const mockStreamdown = StreamdownText as unknown as jest.Mock;
const mockEnrichedMarkdown = EnrichedMarkdownText as unknown as jest.Mock;

afterEach(() => {
  jest.clearAllMocks();
});

test('shows the "thought" label when not active', async () => {
  const { getByText } = await render(
    <ThinkingBlock thinking="reasoning" active={false} onPress={jest.fn()} />,
  );

  expect(getByText('components.messageListItem.thought')).toBeTruthy();
});

test('shows the "thinking" label while active', async () => {
  const { getByText } = await render(
    <ThinkingBlock thinking="reasoning" active onPress={jest.fn()} />,
  );

  expect(getByText('components.messageListItem.thinking')).toBeTruthy();
});

test('streams the reasoning into the preview with blank lines stripped', async () => {
  await render(
    <ThinkingBlock
      thinking={'line one\n\n\nline two'}
      active
      onPress={jest.fn()}
    />,
  );

  expect(mockStreamdown).toHaveBeenCalled();
  expect(mockStreamdown.mock.calls[0][0].markdown).toBe('line one\nline two');
});

test('hands the renderer only the tail of long reasoning', async () => {
  const lines = Array.from(
    { length: 1000 },
    (_, index) => `Step ${index}: weigh the next option.`,
  );

  await render(
    <ThinkingBlock thinking={lines.join('\n\n')} active onPress={jest.fn()} />,
  );

  const markdown: string = mockStreamdown.mock.calls[0][0].markdown;
  expect(lines.join('\n').endsWith(`\n${markdown}`)).toBe(true);
  expect(markdown.length).toBeLessThan(3 * PREVIEW_TAIL_CHARS);
});

test('renders a finished thought without the streaming renderer', async () => {
  await render(
    <ThinkingBlock
      thinking={'line one\n\n\nline two'}
      active={false}
      onPress={jest.fn()}
    />,
  );

  expect(mockStreamdown).not.toHaveBeenCalled();
  expect(mockEnrichedMarkdown.mock.calls[0][0].markdown).toBe(
    'line one\nline two',
  );
});

test('calls onPress when tapped', async () => {
  const onPress = jest.fn();
  const { getByRole } = await render(
    <ThinkingBlock thinking="reasoning" active={false} onPress={onPress} />,
  );

  await fireEvent.press(getByRole('button'));
  expect(onPress).toHaveBeenCalledTimes(1);
});

test('matches the snapshot', async () => {
  const { toJSON } = await render(
    <ThinkingBlock thinking="reasoning" active={false} onPress={jest.fn()} />,
  );
  expect(toJSON()).toMatchSnapshot();
});
