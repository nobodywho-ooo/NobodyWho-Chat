import { ChatEngineError, chatEngineErrorKind } from '../chatEngine';

const nobodyWhoError = (detail: string) =>
  new Error(
    `NobodyWhoError.Error: Error syncing context with chat history: ${detail}`,
  );

test.each([
  'nobodywho::input_exceeds_context',
  'nobodywho::context_shift_too_few_messages',
  'nobodywho::context_too_small_for_response',
])('reads %s as a context that is too small', code => {
  expect(
    chatEngineErrorKind(nobodyWhoError(`too large\ndiagnostic code: ${code}`)),
  ).toBe('contextTooSmall');
});

test('keeps the kind of an adapter error', () => {
  expect(chatEngineErrorKind(new ChatEngineError('refused', 'no'))).toBe(
    'refused',
  );
});

test('leaves any other failure unsorted', () => {
  expect(chatEngineErrorKind(nobodyWhoError('decode failed'))).toBeUndefined();
  expect(chatEngineErrorKind('boom')).toBeUndefined();
});
