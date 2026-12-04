import { act, renderHook } from '@testing-library/react-native';

import { useDelayedVisibility } from '../useDelayedVisibility';

const options = { delay: 500, minDuration: 1000 };

const renderVisibility = (active: boolean) =>
  renderHook(
    ({ isActive }: { isActive: boolean }) =>
      useDelayedVisibility(isActive, options),
    { initialProps: { isActive: active } },
  );

const advance = (ms: number) =>
  act(async () => {
    jest.advanceTimersByTime(ms);
  });

beforeEach(() => {
  jest.useFakeTimers();
});

afterEach(() => {
  jest.useRealTimers();
});

test('a state that ends within the delay never shows', async () => {
  const { result, rerender } = await renderVisibility(true);

  await advance(400);
  await rerender({ isActive: false });
  await advance(2000);

  expect(result.current).toBe(false);
});

test('shows once the state outlasts the delay', async () => {
  const { result } = await renderVisibility(true);

  await advance(499);
  expect(result.current).toBe(false);

  await advance(1);
  expect(result.current).toBe(true);
});

test('once shown, stays up for the minimum duration', async () => {
  const { result, rerender } = await renderVisibility(true);

  await advance(500);
  await advance(200);
  await rerender({ isActive: false });

  await advance(799);
  expect(result.current).toBe(true);

  await advance(1);
  expect(result.current).toBe(false);
});

test('hides at once when it has already been up long enough', async () => {
  const { result, rerender } = await renderVisibility(true);

  await advance(500);
  await advance(3000);
  await rerender({ isActive: false });
  await advance(0);

  expect(result.current).toBe(false);
});

test('a new load during the linger keeps it shown', async () => {
  const { result, rerender } = await renderVisibility(true);

  await advance(500);
  await rerender({ isActive: false });
  await advance(300);
  await rerender({ isActive: true });
  await advance(5000);

  expect(result.current).toBe(true);
});
