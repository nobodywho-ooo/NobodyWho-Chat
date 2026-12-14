import { log } from 'helpers';

// Tells ChatRoot that the voice assistant saved a turn, so it can show the new messages.
// Both screens share one native chat, so only the displayed messages need updating.
export interface ConversationSync {
  conversationId: number;
  modelId: number;
  created: boolean;
}

export type ConversationSyncListener = (sync: ConversationSync) => void;

const listeners = new Set<ConversationSyncListener>();

export const subscribeConversationSync = (
  listener: ConversationSyncListener,
): (() => void) => {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
};

export const notifyConversationSync = (sync: ConversationSync): void => {
  listeners.forEach(listener => {
    try {
      listener(sync);
    } catch (error) {
      log('conversation sync listener error', error, { capture: true });
    }
  });
};
