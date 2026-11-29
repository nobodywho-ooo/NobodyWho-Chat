import { renderHook } from '@testing-library/react-native';
import { rowToConversation } from 'repositories';

import { useReactiveQuery } from '../useReactiveQuery';
import { useConversations } from '../useConversations';

jest.mock('../useReactiveQuery');

const mockUseReactiveQuery = useReactiveQuery as jest.Mock;

beforeEach(() => mockUseReactiveQuery.mockReset());

test('queries the conversations table and wraps the result', async () => {
  const conversations = [{ id: 1 }, { id: 2 }];
  mockUseReactiveQuery.mockReturnValue({ rows: conversations, loading: false });

  const { result } = await renderHook(() => useConversations());

  expect(mockUseReactiveQuery).toHaveBeenCalledWith({
    query:
      'SELECT * FROM conversations ORDER BY pin_order IS NULL, pin_order ASC, last_used DESC, id DESC',
    tables: ['conversations'],
    map: rowToConversation,
  });
  expect(result.current).toEqual({ conversations });
});
