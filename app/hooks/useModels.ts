import { useMemo } from 'react';
import { Model } from 'types';
import { rowToModel } from 'repositories';
import { isModelUsable } from 'services';
import { useReactiveQuery } from './useReactiveQuery';
import { useSystemModelStates } from './useSystemModelStates';

export function useModels() {
  const { rows, loading } = useReactiveQuery<Model>({
    query: 'SELECT * FROM models ORDER BY id',
    tables: ['models'],
    map: rowToModel,
  });
  const systemStates = useSystemModelStates();

  // Hides system models that are in the database but that the OS can't run right now.
  const models = useMemo(
    () => rows.filter(model => isModelUsable(model.id, systemStates)),
    [rows, systemStates],
  );

  return { models, loading };
}
