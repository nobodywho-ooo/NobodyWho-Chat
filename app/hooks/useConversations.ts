import { Conversation } from 'types';
import { CONVERSATIONS_ORDER_BY, rowToConversation } from 'repositories';
import { useReactiveQuery } from './useReactiveQuery';

export function useConversations() {
  const { rows: conversations } = useReactiveQuery<Conversation>({
    query: `SELECT * FROM conversations ${CONVERSATIONS_ORDER_BY}`,
    tables: ['conversations'],
    map: rowToConversation,
  });

  return { conversations };
}
