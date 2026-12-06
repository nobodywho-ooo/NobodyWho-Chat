import React from 'react';
import { Stack, usePathname } from 'expo-router';
import {
  Routes,
  VoicePreferencesProvider,
  useChatHeaderOptions,
  useChatToolbar,
  useMenuToolbar,
  usePushedScreenOptions,
  useVoiceHeaderOptions,
  useVoiceToolbar,
} from 'navigation';

const ChatStack = () => {
  const isVoice = usePathname() === Routes.voice;
  const chatOptions = useChatHeaderOptions();
  const voiceOptions = useVoiceHeaderOptions();
  const menuToolbar = useMenuToolbar();
  const chatToolbar = useChatToolbar();
  const voiceToolbar = useVoiceToolbar();
  const pushedOptions = usePushedScreenOptions();

  return (
    <Stack screenOptions={pushedOptions}>
      <Stack.Screen
        name="(tabs)"
        options={isVoice ? voiceOptions : chatOptions}
      >
        {menuToolbar}
        {isVoice ? voiceToolbar : chatToolbar}
      </Stack.Screen>
      <Stack.Screen name="downloaded-models" options={{ title: '' }} />
    </Stack>
  );
};

export default function ChatLayout() {
  return (
    <VoicePreferencesProvider>
      <ChatStack />
    </VoicePreferencesProvider>
  );
}
