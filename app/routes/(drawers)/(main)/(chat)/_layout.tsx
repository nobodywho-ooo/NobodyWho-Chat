import React from 'react';
import { Stack } from 'expo-router';
import {
  useChatHeaderOptions,
  useChatToolbar,
  useMenuToolbar,
  usePushedScreenOptions,
} from 'navigation';

export default function ChatLayout() {
  const chatOptions = useChatHeaderOptions();
  const menuToolbar = useMenuToolbar();
  const chatToolbar = useChatToolbar();
  const pushedOptions = usePushedScreenOptions();

  return (
    <Stack screenOptions={pushedOptions}>
      <Stack.Screen name="index" options={chatOptions}>
        {menuToolbar}
        {chatToolbar}
      </Stack.Screen>
      <Stack.Screen name="downloaded-models" options={{ title: '' }} />
    </Stack>
  );
}
