import { PushTokenStream } from '../pushTokenStream';

const collect = async (stream: AsyncIterable<string>) => {
  const tokens: string[] = [];
  for await (const token of stream) {
    tokens.push(token);
  }
  return tokens;
};

test('yields tokens pushed before and after iteration starts', async () => {
  const stream = new PushTokenStream();
  stream.push('a');

  const collected = collect(stream);
  stream.push('b');
  await Promise.resolve();
  stream.push('c');
  stream.end();

  expect(await collected).toEqual(['a', 'b', 'c']);
});

test('completed resolves the whole text without anything iterating', async () => {
  const stream = new PushTokenStream();
  stream.push('Hello ');
  stream.push('world');
  stream.end();

  expect(await stream.completed()).toBe('Hello world');
});

test('a failure is thrown after the tokens already pushed', async () => {
  const stream = new PushTokenStream();
  const tokens: string[] = [];
  stream.push('partial');
  stream.fail(new Error('boom'));

  await expect(
    (async () => {
      for await (const token of stream) {
        tokens.push(token);
      }
    })(),
  ).rejects.toThrow('boom');
  expect(tokens).toEqual(['partial']);
  await expect(stream.completed()).rejects.toThrow('boom');
});

test('ignores empty tokens and anything after it settled', async () => {
  const stream = new PushTokenStream();
  stream.push('');
  stream.push('x');
  stream.end();
  stream.push('late');
  stream.fail(new Error('late'));

  expect(await collect(stream)).toEqual(['x']);
  expect(stream.isDone).toBe(true);
});
