import React, {
  useCallback,
  useEffect,
  useLayoutEffect,
  useState,
} from 'react';
import { Pressable, View } from 'react-native';
import { useLocalSearchParams, useNavigation } from 'expo-router';
import { useTranslation } from 'react-i18next';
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

  const renderHeaderRight = useCallback(
    () => (
      <View style={styles.headerActionsContainer}>
        <Pressable
          onPress={() => setDeleteMode(mode => !mode)}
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
    [deleteMode, colors, t],
  );

  useLayoutEffect(() => {
    navigation.setOptions({
      headerRight: showDeleteAction ? renderHeaderRight : undefined,
    });
  }, [navigation, renderHeaderRight, showDeleteAction]);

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
    <HeaderScrollView
      style={[styles.container, { backgroundColor: colors.surface }]}
    >
      <DownloadedModels deleteMode={deleteMode} />
    </HeaderScrollView>
  );
};
