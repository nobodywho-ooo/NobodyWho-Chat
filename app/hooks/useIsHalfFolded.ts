import { useSyncExternalStore } from 'react';
import { addHingeListener, getHinge } from 'expo-hinge';

const subscribe = (onChange: () => void) => {
  const subscription = addHingeListener(onChange);
  return () => subscription.remove();
};

const isPartiallyOpen = () => getHinge()?.status === 'partiallyOpen';

export const useIsHalfFolded = (): boolean =>
  useSyncExternalStore(subscribe, isPartiallyOpen);
