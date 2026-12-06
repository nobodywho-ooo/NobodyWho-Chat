import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import { Stack, type NativeStackNavigationOptions } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { IconButton } from 'components';
import { isIOS } from 'helpers';

import { renderEmptyHeaderTitle, useMenuHeaderOptions } from './MenuHeader';

interface VoicePreferencesValue {
  canOpenPreferences: boolean;
  showPreferences: boolean;
  setCanOpenPreferences: (canOpen: boolean) => void;
  openPreferences: () => void;
  closePreferences: () => void;
}

export const VoicePreferencesContext = createContext<VoicePreferencesValue>({
  canOpenPreferences: false,
  showPreferences: false,
  setCanOpenPreferences: () => undefined,
  openPreferences: () => undefined,
  closePreferences: () => undefined,
});

export const useVoicePreferences = () => useContext(VoicePreferencesContext);

export const VoicePreferencesProvider = ({
  children,
}: {
  children: ReactNode;
}) => {
  const [canOpenPreferences, setCanOpenPreferences] = useState(false);
  const [isOpen, setOpen] = useState(false);

  // A turn starting or an answer landing takes the panel down for good
  useEffect(() => {
    if (!canOpenPreferences) {
      setOpen(false);
    }
  }, [canOpenPreferences]);

  const openPreferences = useCallback(() => setOpen(true), []);
  const closePreferences = useCallback(() => setOpen(false), []);

  const value = useMemo<VoicePreferencesValue>(
    () => ({
      canOpenPreferences,
      showPreferences: isOpen && canOpenPreferences,
      setCanOpenPreferences,
      openPreferences,
      closePreferences,
    }),
    [canOpenPreferences, isOpen, openPreferences, closePreferences],
  );

  return (
    <VoicePreferencesContext.Provider value={value}>
      {children}
    </VoicePreferencesContext.Provider>
  );
};

export const VoicePreferencesHeaderButton = () => {
  const { t } = useTranslation();
  const {
    canOpenPreferences,
    showPreferences,
    openPreferences,
    closePreferences,
  } = useVoicePreferences();

  if (showPreferences) {
    return (
      <IconButton
        icon={{ iosIconName: 'xmark', androidIconName: 'close' }}
        accessibilityLabel={t('screens.voiceAssistant.close')}
        onPress={closePreferences}
      />
    );
  }

  if (!canOpenPreferences) {
    return null;
  }

  return (
    <IconButton
      icon={{ iosIconName: 'gearshape', androidIconName: 'settings' }}
      accessibilityLabel={t('screens.voiceAssistant.preferences')}
      onPress={openPreferences}
    />
  );
};

const renderPreferencesHeaderButton = () => <VoicePreferencesHeaderButton />;

export const useVoiceHeaderOptions = (): NativeStackNavigationOptions => {
  const { t } = useTranslation();
  const { showPreferences } = useVoicePreferences();
  const menuOptions = useMenuHeaderOptions(
    showPreferences ? t('screens.voiceAssistant.preferences') : '',
  );

  return useMemo<NativeStackNavigationOptions>(
    () => ({
      ...menuOptions,
      // iOS: the bar may hold nothing else, see EmptyHeaderTitle
      ...(isIOS && !showPreferences && { headerTitle: renderEmptyHeaderTitle }),
      ...(!isIOS && { headerRight: renderPreferencesHeaderButton }),
    }),
    [menuOptions, showPreferences],
  );
};

// iOS: the preferences / close button as a native header item, passed as a
// child of the voice tab's <Stack.Screen>.
export const useVoiceToolbar = (): React.ReactElement | null => {
  const { t } = useTranslation();
  const {
    canOpenPreferences,
    showPreferences,
    openPreferences,
    closePreferences,
  } = useVoicePreferences();

  return useMemo(() => {
    if (!isIOS || !canOpenPreferences) {
      return null;
    }

    return (
      <Stack.Toolbar placement="right">
        {showPreferences ? (
          <Stack.Toolbar.Button icon="xmark" onPress={closePreferences}>
            {t('screens.voiceAssistant.close')}
          </Stack.Toolbar.Button>
        ) : (
          <Stack.Toolbar.Button icon="gearshape" onPress={openPreferences}>
            {t('screens.voiceAssistant.preferences')}
          </Stack.Toolbar.Button>
        )}
      </Stack.Toolbar>
    );
  }, [
    t,
    canOpenPreferences,
    showPreferences,
    openPreferences,
    closePreferences,
  ]);
};
