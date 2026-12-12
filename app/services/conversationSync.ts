import { log } from 'helpers';

// Pub-sub mirroring services/tools.ts and database/appState.ts: subscribe
// returns its unsubscribe, and notify isolates listener errors so one failing
// listener can't break the caller.
//
// The voice assistant (VoiceAssistantScreen) and the chat screen render from
// separate state but drive the *same* native Chat instance. When the voice
// assistant persists a turn (see useVoiceConversation) it notifies here with the
// conversation it wrote to, so the chat root (ChatRoot) can reflect those
// messages — the shared chat already holds the turn's context, so only the
// displayed history needs syncing.
//
// A turn files itself under the conversation in use when it *started*, and the
// user may have opened another one (or another model) by the time it lands. So
// the event says which model the turn ran on and whether it created the
// conversation: the chat root adopts a conversation only when the turn created
// it from the empty chat that is still showing, never one the user has left.
export interface ConversationSync {
  conversationId: number;
  modelId: number;
  /** The turn opened this conversation: it was the first message of a new chat. */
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
