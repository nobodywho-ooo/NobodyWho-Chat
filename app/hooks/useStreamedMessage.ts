import { useCallback, useSyncExternalStore } from 'react';
import type { DisplayMessage } from 'types';

// An answer being written changes with every flush, ~20 times a second. Kept in
// the chat screen's message state, each flush would render the whole screen and
// hand the list a new array, when only the answer's own row changes. So while a
// turn runs, its message lives here, keyed by uid, and its row reads it from
// here (useStreamedMessage). The screen's state learns it once, when the turn
// is over (settle).
const messages = new Map<string, DisplayMessage>();
const listeners = new Map<string, Set<() => void>>();

export const streamedMessageStore = {
  get: (uid: string): DisplayMessage | undefined => messages.get(uid),

  // Publishes the latest state of a message that is being written.
  set: (uid: string, message: DisplayMessage) => {
    messages.set(uid, message);
    listeners.get(uid)?.forEach(listener => listener());
  },

  // Takes a finished message back out, for the caller to put into the screen's
  // own state. Its row isn't told: it keeps showing this very object until the
  // list hands it the same one as its item, so there is nothing to render in
  // between.
  settle: (uid: string): DisplayMessage | undefined => {
    const message = messages.get(uid);
    messages.delete(uid);
    return message;
  },

  subscribe: (uid: string, listener: () => void) => {
    let forUid = listeners.get(uid);

    if (forUid === undefined) {
      forUid = new Set();
      listeners.set(uid, forUid);
    }

    const subscribed = forUid;
    subscribed.add(listener);

    return () => {
      subscribed.delete(listener);

      if (subscribed.size === 0 && listeners.get(uid) === subscribed) {
        listeners.delete(uid);
      }
    };
  },
};

const noop = () => {};

// The message as it stands right now: the streamed one while it is being
// written, the listed one otherwise.
export const useStreamedMessage = (message: DisplayMessage): DisplayMessage => {
  const { uid } = message;

  const subscribe = useCallback(
    (listener: () => void) =>
      uid === undefined ? noop : streamedMessageStore.subscribe(uid, listener),
    [uid],
  );
  const getSnapshot = useCallback(
    () => (uid === undefined ? undefined : messages.get(uid)),
    [uid],
  );

  return useSyncExternalStore(subscribe, getSnapshot) ?? message;
};
