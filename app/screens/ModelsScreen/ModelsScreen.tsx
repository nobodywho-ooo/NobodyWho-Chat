import React, { useCallback, useLayoutEffect, useState } from 'react';
import { Alert, View } from 'react-native';
import { Stack, useNavigation } from 'expo-router';
import { HeaderScrollView } from 'components';
import { useTranslation } from 'react-i18next';
import {
  useActiveDownloadIds,
  useHasResumedAtLaunch,
  useModelDownloader,
  useStyled,
} from 'hooks';
import { isIOS, modelSizeLabel } from 'helpers';
import { Spacings } from 'style';
import { Model } from 'types';

import styles from './ModelsScreen.styles';
import { useAvailableModels } from './useAvailableModels';
import {
  AvailableModels,
  DownloadedModelsSection,
  DownloadingModelsSheet,
  DownloadsHeaderButton,
  InUseModels,
  ModelsTabs,
  type ModelsTab,
} from './components';

export const ModelsScreen: React.FC = () => {
  const { t } = useTranslation();
  const { colors } = useStyled();
  const navigation = useNavigation();
  const [tab, setTab] = useState<ModelsTab>('discover');
  const [isDownloadsSheetOpen, setDownloadsSheetOpen] = useState(false);

  const {
    downloads,
    availableModels,
    recommendedModels,
    inUseModels,
    isLoading,
    hasError,
    hasFetched,
    refetch,
  } = useAvailableModels();
  const {
    startDownload,
    promptStopDownload,
    promptStopDownloads,
    retryDownload,
  } = useModelDownloader();
  const activeDownloadIds = useActiveDownloadIds();
  const hasResumedAtLaunch = useHasResumedAtLaunch();
  const hasDownloads = downloads.length > 0;

  // A download still listed but no longer running has failed (offline, a part
  // out of retries) and waits for the user to resume it. Until the launch
  // resume has run, every listed download counts as running.
  const interruptedDownloadIds: ReadonlySet<number> = new Set(
    hasResumedAtLaunch
      ? downloads
          .map(({ model }) => model.id)
          .filter(id => !activeDownloadIds.has(id))
      : [],
  );
  const areDownloadsInterrupted =
    hasDownloads && interruptedDownloadIds.size === downloads.length;

  if (!hasDownloads && isDownloadsSheetOpen) {
    setDownloadsSheetOpen(false);
  }

  const openDownloadsSheet = useCallback(() => setDownloadsSheetOpen(true), []);
  const closeDownloadsSheet = useCallback(
    () => setDownloadsSheetOpen(false),
    [],
  );

  const stopAllDownloads = useCallback(
    () => promptStopDownloads(downloads.map(({ model }) => model)),
    [downloads, promptStopDownloads],
  );

  const renderHeaderRight = useCallback(
    () => (
      <View style={styles.headerRight}>
        <DownloadsHeaderButton
          interrupted={areDownloadsInterrupted}
          onPress={openDownloadsSheet}
        />
      </View>
    ),
    [openDownloadsSheet, areDownloadsInterrupted],
  );

  useLayoutEffect(() => {
    if (isIOS) {
      return;
    }

    navigation.setOptions({
      headerRight: hasDownloads ? renderHeaderRight : undefined,
    });
  }, [navigation, renderHeaderRight, hasDownloads]);

  const downloadsLabel = t(
    areDownloadsInterrupted
      ? 'screens.models.downloadsInterrupted'
      : 'screens.models.downloadsInProgress',
    { count: downloads.length },
  );
  const downloadsToolbar = isIOS && hasDownloads && (
    <Stack.Toolbar placement="right">
      <Stack.Toolbar.Button onPress={openDownloadsSheet}>
        <Stack.Toolbar.Icon
          sf={areDownloadsInterrupted ? 'pause.fill' : 'arrow.down'}
        />
        <Stack.Toolbar.Label>{downloadsLabel}</Stack.Toolbar.Label>
        <Stack.Toolbar.Badge
          style={{
            backgroundColor: colors.primary,
            color: colors.ctaContentPrimary,
          }}
        >
          {String(downloads.length)}
        </Stack.Toolbar.Badge>
      </Stack.Toolbar.Button>
    </Stack.Toolbar>
  );

  const confirmDownload = useCallback(
    (model: Model) =>
      Alert.alert(
        t('screens.models.confirmDownloadTitle', { name: model.name }),
        t('screens.models.confirmDownloadMessage', {
          name: model.name,
          size: modelSizeLabel(model.sizeGB),
        }),
        [
          { text: t('common.cancel'), style: 'cancel' },
          {
            text: t('screens.models.confirmDownload'),
            isPreferred: true,
            onPress: () => startDownload(model),
          },
        ],
      ),
    [t, startDownload],
  );

  const showModelInfo = useCallback(
    () =>
      Alert.alert(
        t('screens.models.chooseModelTitle'),
        t('screens.models.chooseModelMessage'),
      ),
    [t],
  );

  const backgroundColor = isIOS ? colors.surfaceSecondary : colors.surface;

  return (
    <>
      {downloadsToolbar}
      <HeaderScrollView style={[styles.container, { backgroundColor }]}>
        <ModelsTabs selected={tab} onSelect={setTab} />

        {(tab === 'discover' || tab === 'recommended') && (
          <AvailableModels
            models={tab === 'recommended' ? recommendedModels : availableModels}
            isLoading={isLoading}
            hasError={hasError}
            hasFetched={hasFetched}
            onModelPress={confirmDownload}
            onRetry={refetch}
            onInfoPress={showModelInfo}
          />
        )}

        {tab === 'inUse' && <InUseModels models={inUseModels} />}

        {tab === 'downloaded' && <DownloadedModelsSection />}

        <View style={{ height: Spacings.lg }} />
      </HeaderScrollView>
      <DownloadingModelsSheet
        visible={isDownloadsSheetOpen}
        downloads={downloads}
        interruptedIds={interruptedDownloadIds}
        onStopPress={promptStopDownload}
        onResumePress={retryDownload}
        onStopAllPress={stopAllDownloads}
        onClose={closeDownloadsSheet}
      />
    </>
  );
};
