import React from 'react';
import { useTranslation } from 'react-i18next';
import { Stack } from 'expo-router';
import { useMenuHeaderOptions, useMenuToolbar } from 'navigation';

export default function ModelsLayout() {
  const { t } = useTranslation();
  const options = useMenuHeaderOptions(t('navigation.models'));
  const menuToolbar = useMenuToolbar();

  return (
    <Stack>
      <Stack.Screen name="index" options={options}>
        {menuToolbar}
      </Stack.Screen>
    </Stack>
  );
}
