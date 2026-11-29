import { useCallback } from 'react';
import { getAppState, setAppState } from 'database';
import {
  deleteConversation,
  getDocumentPathsByConversationId,
} from 'repositories';
import { deleteMessageDocuments, log } from 'helpers';
import { useAiService } from 'services';

// Deletes a conversation with its messages and their attached files. The one
// open in the chat is let go of first, its answer stopped, so the chat falls
// back to a new conversation instead of writing into a deleted one.
export function useDeleteConversation() {
  const { slots } = useAiService();

  return useCallback(
    async (id: number) => {
      if (getAppState().conversationIdInUse === id) {
        slots.chat.ref.current?.stopGeneration();
        setAppState({ conversationIdInUse: undefined });
      }

      try {
        const documentPaths = await getDocumentPathsByConversationId(id);
        await deleteConversation(id);
        await deleteMessageDocuments(documentPaths);
      } catch (error) {
        log('Failed to delete conversation', error, { capture: true });
      }
    },
    [slots],
  );
}
