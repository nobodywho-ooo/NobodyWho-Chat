import React, { useCallback } from 'react';
import { router } from 'expo-router';
import { VoiceAssistantScreen } from 'screens';

import { Routes } from './routes';

export const VoiceAssistantRoute = () => {
  const openModels = useCallback(() => router.navigate(Routes.models), []);

  return <VoiceAssistantScreen onOpenModels={openModels} />;
};
