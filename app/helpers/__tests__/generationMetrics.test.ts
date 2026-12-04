import { computeGenerationMetrics } from '../generationMetrics';

afterEach(() => {
  jest.restoreAllMocks();
});

test('returns nothing when no token ever arrived', () => {
  expect(computeGenerationMetrics(1000, undefined, 0)).toEqual({});
});

test('returns nothing when the stream produced zero tokens', () => {
  expect(computeGenerationMetrics(1000, 1200, 0)).toEqual({});
});

test('time to first token is the gap between start and the first token', () => {
  // Freeze "now" so the generation window is deterministic.
  jest.spyOn(Date, 'now').mockReturnValue(2000);
  const { timeToFirstToken } = computeGenerationMetrics(1000, 1300, 5);
  expect(timeToFirstToken).toBe(300);
});

test('tokens/sec is tokens over the time since the first token', () => {
  // First token at 1300, now at 2300 → a 1s generation window; 10 tokens → 10 tok/s.
  jest.spyOn(Date, 'now').mockReturnValue(2300);
  const { tokensPerSecond } = computeGenerationMetrics(1000, 1300, 10);
  expect(tokensPerSecond).toBeCloseTo(10);
});

test('an answer that arrived in one burst is measured over the whole turn', () => {
  // The whole answer landed at 2500 and the stream ended right after: the 1ms
  // first-token window says nothing about decoding. 15 tokens over the 1.5s
  // turn → 10 tok/s, not 15000.
  jest.spyOn(Date, 'now').mockReturnValue(2501);
  const { tokensPerSecond, timeToFirstToken } = computeGenerationMetrics(
    1000,
    2500,
    15,
  );
  expect(timeToFirstToken).toBe(1500);
  expect(tokensPerSecond).toBeCloseTo(15 / 1.501);
});

test('never divides by zero when everything happens in the same millisecond', () => {
  jest.spyOn(Date, 'now').mockReturnValue(1000);
  const { tokensPerSecond } = computeGenerationMetrics(1000, 1000, 1);
  expect(tokensPerSecond).toBe(1000); // 1 token / (1ms / 1000)
  expect(Number.isFinite(tokensPerSecond)).toBe(true);
});
