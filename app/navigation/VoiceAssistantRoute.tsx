import React, { useCallback } from 'react';
import { router } from 'expo-router';
import { VoiceAssistantScreen } from 'screens';

import { Routes } from './routes';
import { useVoicePreferences } from './VoiceHeader';

export const VoiceAssistantRoute = () => {
  const openModels = useCallback(() => router.navigate(Routes.models), []);
  const { showPreferences, setCanOpenPreferences } = useVoicePreferences();

  return (
    <VoiceAssistantScreen
      onOpenModels={openModels}
      showPreferences={showPreferences}
      onCanOpenPreferencesChange={setCanOpenPreferences}
    />
  );
};
