import { useCallback, useSyncExternalStore } from 'react';
import type { DisplayMessage } from 'types';

// Avoid re-render ChatScreen every token

const messages = new Map<string, DisplayMessage>();
const listeners = new Map<string, Set<() => void>>();

export const streamedMessageStore = {
  get: (uid: string): DisplayMessage | undefined => messages.get(uid),

  set: (uid: string, message: DisplayMessage) => {
    messages.set(uid, message);
    listeners.get(uid)?.forEach(listener => listener());
  },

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
