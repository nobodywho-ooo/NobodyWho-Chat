import { useSyncExternalStore } from 'react';
import { getSystemModelStates, subscribeSystemModelStates } from 'services';

export const useSystemModelStates = () =>
  useSyncExternalStore(subscribeSystemModelStates, getSystemModelStates);
