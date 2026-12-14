import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Alert } from 'react-native';
import { useTranslation } from 'react-i18next';
import {
  checkDiskSpaceForModels,
  CuratedModel,
  CuratedAvailability,
  DeviceCatalogue,
  log,
  modelDownloadProgress,
  curatedAvailability,
  sizeWeightedProgress,
} from 'helpers';
import { getModelById } from 'repositories';
import { getModelCatalogue, useModelCatalogue } from 'services';
import { MODEL_SLOTS, Model } from 'types';
import { useAppState } from './useAppState';
import { isDownloadActive, useModelDownloader } from './useModelDownloader';
import { useModelDownloads } from './useModelDownloads';
import { useModels } from './useModels';

export type DownloadOutcome =
  'done' | 'inProgress' | 'cancelled' | 'notEnoughSpace' | 'failed';

interface DownloadCuratedOptions {
  alertOnFailure?: boolean;
}

export interface CuratedModels {
  availabilityOf: (curated: readonly CuratedModel[]) => CuratedAvailability;
  ramGB: number | undefined;
  isLoaded: boolean;
  isDownloading: boolean;
  progress: number;
  downloadCurated: (
    curated: readonly CuratedModel[],
    options?: DownloadCuratedOptions,
  ) => Promise<DownloadOutcome>;
  cancel: () => Promise<void>;
}

export const useCuratedModels = (
  initialCatalogue?: DeviceCatalogue,
  fetchFor?: readonly CuratedModel[],
): CuratedModels => {
  const { t } = useTranslation();
  const appState = useAppState();
  const { models: storedModels, loading: isModelsLoading } = useModels();
  const { downloads, loading: isDownloadsLoading } = useModelDownloads();
  const { startDownload, stopDownload, warnNotEnoughSpace, resumeDownload } =
    useModelDownloader();

  const store = useModelCatalogue();
  const [hasRequested, setHasRequested] = useState(false);

  const catalogue: DeviceCatalogue | 'loading' | 'failed' =
    initialCatalogue ??
    store.catalogue ??
    (hasRequested && store.hasFailed && !store.isFetching
      ? 'failed'
      : 'loading');

  // The models the user asked for in this session, kept so progress can still
  // count a model whose download row has already gone (it finished).
  const [targets, setTargets] = useState<Model[]>([]);
  const [isDownloading, setIsDownloading] = useState(false);

  // Bumped by every downloadCurated/cancel so a batch settling after the user
  // cancelled (or started another one) can't reset the newer state.
  const batchRef = useRef(0);
  // Aborted by cancel() so a download not started yet never starts.
  const batchAbortRef = useRef<AbortController | undefined>(undefined);
  // cancel() may run from an awaited callback; read the latest values.
  const targetsRef = useRef(targets);
  targetsRef.current = targets;

  const isLoaded = !isModelsLoading && !isDownloadsLoading;

  const inUseIds = useMemo(
    () =>
      MODEL_SLOTS.flatMap(({ appStateKey }) => {
        const id = appState[appStateKey];
        return id === undefined ? [] : [id];
      }),
    [appState],
  );

  const availabilityOf = useCallback(
    (curated: readonly CuratedModel[]): CuratedAvailability =>
      isLoaded
        ? curatedAvailability(curated, {
            installed: storedModels,
            downloads,
            inUseIds,
            catalogue,
          })
        : { kind: 'loading' },
    [isLoaded, storedModels, downloads, inUseIds, catalogue],
  );

  // With `fetchFor`, the catalogue is only fetched once one of its entries is
  // missing: installed or on their way, it is never read.
  const needsCatalogue =
    catalogue === 'loading' &&
    !hasRequested &&
    (fetchFor === undefined ||
      (isLoaded && availabilityOf(fetchFor).kind === 'loading'));

  useEffect(() => {
    if (!needsCatalogue) {
      return;
    }

    setHasRequested(true);
    getModelCatalogue().catch(error =>
      log('useCuratedModels getModelCatalogue', error),
    );
  }, [needsCatalogue]);

  const progress = useMemo(
    () =>
      sizeWeightedProgress(
        targets.map(model => {
          const download = downloads.find(entry => entry.model.id === model.id);

          if (download) {
            return { model, progress: modelDownloadProgress(download) };
          }

          const isStored = storedModels.some(stored => stored.id === model.id);

          return { model, progress: isStored ? 1 : 0 };
        }),
      ),
    [targets, downloads, storedModels],
  );

  const downloadCurated = useCallback(
    async (
      curated: readonly CuratedModel[],
      { alertOnFailure = true }: DownloadCuratedOptions = {},
    ): Promise<DownloadOutcome> => {
      const fail = (): DownloadOutcome => {
        if (alertOnFailure) {
          Alert.alert(
            t('screens.models.downloadFailedTitle'),
            t('screens.models.downloadFailedMessage'),
          );
        }

        return 'failed';
      };

      const availability = availabilityOf(curated);

      if (availability.kind === 'ready') {
        return 'done';
      }

      // Downloads still transferring are left to finish. An interrupted one (it
      // failed, e.g. offline, and its row waits for the next return to the
      // app) is resumed below as a batch, so a retry actually retries.
      if (
        availability.kind === 'inProgress' &&
        availability.downloads.every(({ model }) => isDownloadActive(model.id))
      ) {
        return 'inProgress';
      }

      if (
        availability.kind !== 'automatic' &&
        availability.kind !== 'inProgress'
      ) {
        return fail();
      }

      const { models: modelsToDownload, pending } =
        availability.kind === 'automatic'
          ? availability
          : { models: [], pending: availability.downloads };
      const batchModels = [
        ...modelsToDownload,
        ...pending.map(({ model }) => model),
      ];

      // Only new downloads need room: resumed ones had theirs checked when
      // they started.
      if (modelsToDownload.length > 0) {
        const spaceCheck = checkDiskSpaceForModels(modelsToDownload, downloads);

        if (!spaceCheck.fits) {
          warnNotEnoughSpace(modelsToDownload, spaceCheck);

          return 'notEnoughSpace';
        }
      }

      const batch = ++batchRef.current;
      const batchAbort = new AbortController();
      batchAbortRef.current = batchAbort;
      setTargets(batchModels);
      setIsDownloading(true);

      // Stays undefined if that fails, so nothing is cleaned up on a guess
      let failedModels: Model[] | undefined;

      try {
        // Settled, not all: one failing to start must not settle the batch
        // while the others are still downloading.
        const started = await Promise.allSettled([
          ...modelsToDownload.map(model =>
            startDownload(model, {
              alertOnFailure: false,
              signal: batchAbort.signal,
              skipSpaceCheck: true,
            }),
          ),
          ...pending.map(download =>
            resumeDownload(download, { alertOnFailure: false }),
          ),
        ]);

        started.forEach(result => {
          if (result.status === 'rejected') {
            log('useCuratedModels startDownload', result.reason);
          }
        });

        const stored = await Promise.all(
          batchModels.map(model => getModelById(model.id)),
        );

        failedModels = batchModels.filter((_, i) => stored[i] === undefined);
      } catch (error) {
        log('useCuratedModels downloadCurated', error);
      }

      if (batch !== batchRef.current) {
        return 'cancelled';
      }

      setTargets([]);
      setIsDownloading(false);

      if (failedModels?.length === 0) {
        return 'done';
      }

      const stillFailed = failedModels?.filter(
        model => !isDownloadActive(model.id),
      );

      if (stillFailed?.length === 0) {
        return 'inProgress';
      }

      return fail();
    },
    [
      availabilityOf,
      downloads,
      startDownload,
      resumeDownload,
      warnNotEnoughSpace,
      t,
    ],
  );

  // Only the ones not installed
  // Resolves once every download row it stops is gone, so a new batch started
  // after it can't mistake them for downloads still in progress.
  const cancel = useCallback(async () => {
    batchRef.current++;
    batchAbortRef.current?.abort();
    const stopped = targetsRef.current.map(target => {
      if (isDownloadActive(target.id)) {
        return stopDownload(target);
      }

      return getModelById(target.id)
        .then(stored => {
          if (stored === undefined) {
            return stopDownload(target);
          }
        })
        .catch(error => log('useCuratedModels cancel', error));
    });
    setTargets([]);
    setIsDownloading(false);

    await Promise.all(stopped);
  }, [stopDownload]);

  const ramGB =
    catalogue === 'loading' || catalogue === 'failed'
      ? undefined
      : catalogue.ramGB;

  return useMemo(
    () => ({
      availabilityOf,
      ramGB,
      isLoaded,
      isDownloading,
      progress,
      downloadCurated,
      cancel,
    }),
    [
      availabilityOf,
      ramGB,
      isLoaded,
      isDownloading,
      progress,
      downloadCurated,
      cancel,
    ],
  );
};
