import {
  AppleTokenCounter,
  MESSAGE_OVERHEAD_TOKENS,
  estimateMessageTokens,
} from '../apple/appleTokenCounter';

jest.mock('helpers', () => ({ log: jest.fn() }));

const user = (content: string) => ({ role: 'user' as const, content });

test('counts each text with the tokenizer once, plus the message overhead', async () => {
  const countTokens = jest.fn(async (text: string) => text.length);
  const counter = new AppleTokenCounter({ countTokens }, true);
  const messages = [user('hello'), user('hi'), user('hello')];

  const size = await counter.sizer(messages);
  expect(size(user('hello'))).toBe(5 + MESSAGE_OVERHEAD_TOKENS);
  expect(size(user('hi'))).toBe(2 + MESSAGE_OVERHEAD_TOKENS);
  expect(countTokens).toHaveBeenCalledTimes(2);

  // The next request reuses what was counted.
  await counter.sizer([...messages, user('new')]);
  expect(countTokens).toHaveBeenCalledTimes(3);
  expect(countTokens).toHaveBeenLastCalledWith('new');
});

test('estimates where the tokenizer can not be asked', async () => {
  const countTokens = jest.fn();
  const counter = new AppleTokenCounter({ countTokens }, false);

  const size = await counter.sizer([user('hello world')]);

  expect(size(user('hello world'))).toBe(
    estimateMessageTokens(user('hello world')),
  );
  expect(countTokens).not.toHaveBeenCalled();
  expect(counter.countsExactly).toBe(false);
});

test('a failed count falls back to the estimate and stops counting', async () => {
  const countTokens = jest.fn().mockRejectedValue(new Error('unsupported'));
  const counter = new AppleTokenCounter({ countTokens }, true);

  const size = await counter.sizer([user('hello world')]);

  expect(size(user('hello world'))).toBe(
    estimateMessageTokens(user('hello world')),
  );
  expect(counter.countsExactly).toBe(false);

  await counter.sizer([user('another')]);
  expect(countTokens).toHaveBeenCalledTimes(1);
});
