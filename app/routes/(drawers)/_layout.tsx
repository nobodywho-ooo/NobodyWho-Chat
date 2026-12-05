import React from 'react';
import { Slot } from 'expo-router';
import { DrawerCoordinationProvider } from 'navigation';

export default function DrawersLayout() {
  return (
    <DrawerCoordinationProvider>
      <Slot />
    </DrawerCoordinationProvider>
  );
}
