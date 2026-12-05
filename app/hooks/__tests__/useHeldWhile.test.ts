import { renderHook } from '@testing-library/react-native';

import { useHeldWhile } from '../useHeldWhile';

const renderHeld = (value: string, hold: boolean) =>
  renderHook(({ v, h }: { v: string; h: boolean }) => useHeldWhile(v, h), {
    initialProps: { v: value, h: hold },
  });

test('follows the value while not holding', async () => {
  const { result, rerender } = await renderHeld('a', false);
  expect(result.current).toBe('a');

  await rerender({ v: 'b', h: false });
  expect(result.current).toBe('b');
});

test('keeps the last settled value while holding, then jumps to the latest', async () => {
  const { result, rerender } = await renderHeld('vision', false);

  await rerender({ v: 'text', h: true });
  expect(result.current).toBe('vision');

  await rerender({ v: 'vision', h: true });
  expect(result.current).toBe('vision');

  await rerender({ v: 'audio', h: false });
  expect(result.current).toBe('audio');
});

test('holding from the start shows the initial value', async () => {
  const { result, rerender } = await renderHeld('a', true);

  await rerender({ v: 'b', h: true });
  expect(result.current).toBe('a');
});
