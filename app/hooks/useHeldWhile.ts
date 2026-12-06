import { useState } from 'react';

/**
 * `value`, except while `hold` is true: then the last value seen while it was
 * false. For UI that should jump straight to its settled state rather than
 * show every intermediate one — e.g. the chat model's capabilities, which reset
 * when it unloads in the background and come back once it reloads.
 *
 * Compared with Object.is, so pass primitives (or stable references).
 */
export const useHeldWhile = <T>(value: T, hold: boolean): T => {
  const [held, setHeld] = useState(value);

  if (!hold && !Object.is(held, value)) {
    setHeld(value);
  }

  return hold ? held : value;
};
