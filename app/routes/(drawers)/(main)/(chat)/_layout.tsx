import React from 'react';
import { Stack, usePathname } from 'expo-router';
import {
  Routes,
  useChatHeaderOptions,
  useChatToolbar,
  useMenuHeaderOptions,
  useMenuToolbar,
  usePushedScreenOptions,
} from 'navigation';

export default function ChatLayout() {
  const isVoice = usePathname() === Routes.voice;
  const chatOptions = useChatHeaderOptions();
  // The voice tab keeps only the menu button.
  const voiceOptions = useMenuHeaderOptions();
  const menuToolbar = useMenuToolbar();
  const chatToolbar = useChatToolbar();
  const pushedOptions = usePushedScreenOptions();

  return (
    <Stack screenOptions={pushedOptions}>
      <Stack.Screen
        name="(tabs)"
        options={isVoice ? voiceOptions : chatOptions}
      >
        {menuToolbar}
        {isVoice ? null : chatToolbar}
      </Stack.Screen>
      <Stack.Screen name="downloaded-models" options={{ title: '' }} />
    </Stack>
  );
}
