import React, {
  useCallback,
  useEffect,
  useLayoutEffect,
  useState,
} from 'react';
import { Pressable, View } from 'react-native';
import { Stack, useLocalSearchParams, useNavigation } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { isIOS } from 'helpers';
import { useModels, useStyled } from 'hooks';
import { isSystemModel } from 'types';
import {
  DownloadedModels,
  HeaderScrollView,
  PlatformIcon,
  Text,
} from 'components';

import styles from './DownloadedModelsScreen.styles';

export const DownloadedModelsScreen: React.FC = () => {
  const { t } = useTranslation();
  const { colors } = useStyled();
  const { models } = useModels();
  const navigation = useNavigation();
  const params = useLocalSearchParams<{ canDelete?: string }>();
  const [deleteMode, setDeleteMode] = useState(false);

  const canDelete = params.canDelete === 'true';
  const hasModels = models.length > 0;
  const hasDeletableModels = models.some(model => !isSystemModel(model));

  useEffect(() => {
    if (!hasDeletableModels && deleteMode) {
      setDeleteMode(false);
    }
  }, [hasDeletableModels, deleteMode]);

  const showDeleteAction = hasDeletableModels && canDelete;

  const toggleDeleteMode = useCallback(() => setDeleteMode(mode => !mode), []);

  const renderHeaderRight = useCallback(
    () => (
      <View style={styles.headerActionsContainer}>
        <Pressable
          onPress={toggleDeleteMode}
          hitSlop={8}
          accessibilityRole="button"
        >
          {deleteMode ? (
            <Text variant="body1" bold style={{ color: colors.primary }}>
              {t('common.cancel')}
            </Text>
          ) : (
            <PlatformIcon
              iosIconName="trash"
              androidIconName="delete"
              color={colors.dangerSurface}
              size={22}
            />
          )}
        </Pressable>
      </View>
    ),
    [deleteMode, colors, t, toggleDeleteMode],
  );

  useLayoutEffect(() => {
    if (isIOS) {
      return;
    }

    navigation.setOptions({
      headerRight: showDeleteAction ? renderHeaderRight : undefined,
    });
  }, [navigation, renderHeaderRight, showDeleteAction]);

  const deleteToolbar = isIOS && showDeleteAction && (
    <Stack.Toolbar placement="right">
      {deleteMode ? (
        <Stack.Toolbar.Button
          icon="xmark"
          tintColor={colors.onSurface}
          onPress={toggleDeleteMode}
        >
          {t('common.cancel')}
        </Stack.Toolbar.Button>
      ) : (
        <Stack.Toolbar.Button
          icon="trash"
          tintColor={colors.dangerSurface}
          onPress={toggleDeleteMode}
        >
          {t('screens.downloadedModels.delete')}
        </Stack.Toolbar.Button>
      )}
    </Stack.Toolbar>
  );

  if (!hasModels) {
    return (
      <View style={styles.noModelContainer}>
        <Text variant="h4" style={styles.noModelContainerText}>
          {t('screens.downloadedModels.noModelDownloaded')}
        </Text>
      </View>
    );
  }

  return (
    <>
      {deleteToolbar}
      <HeaderScrollView
        style={[styles.container, { backgroundColor: colors.surface }]}
      >
        <DownloadedModels deleteMode={deleteMode} />
      </HeaderScrollView>
    </>
  );
};
