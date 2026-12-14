import React, { useCallback } from 'react';
import { Pressable, StyleProp, View, ViewStyle } from 'react-native';
import type { AndroidIconName, IosIconName } from 'types';
import { useTranslation } from 'react-i18next';
import { useStyled } from 'hooks';
import {
  getFamilyIcon,
  getPipelineIcon,
  modelSizeLabel,
  parameterCountLabel,
  TWELVE_GB_PHONE_MIN_RAM_GB,
} from 'helpers';
import { useDeviceRamGB } from 'services';
import { Model, isSystemModel, pipelineLabel } from 'types';

import { Text, fontSizes } from '../Text/Text';
import { PlatformIcon } from '../PlatformIcon/PlatformIcon';
import { ProgressBar } from '../ProgressBar/ProgressBar';
import { Tag } from '../Tag/Tag';

import { ModelFeatureTags } from './ModelFeatureTags';
import { catalogueTagLabel } from './catalogueTagLabel';
import styles, { getContainerStyle } from './ModelCard.styles';

const HEAVY_PROCESSING_SIZE_GB = 2;
const LOGO_SIZE = 28;
const ACTION_ICON_SIZE = 24;

interface ModelCardProps {
  style?: StyleProp<ViewStyle>;
  bordered?: boolean;
  isSelected?: boolean;
  isDownloaded?: boolean;
  deleteMode?: boolean;
  model: Model;
  downloadProgress?: number;
  // The download stopped short of the end (it failed) and waits to be resumed.
  isDownloadInterrupted?: boolean;
  onPress?: (model: Model) => void;
}

const ModelCardView: React.FC<ModelCardProps> = ({
  style,
  bordered = true,
  isSelected,
  isDownloaded,
  deleteMode,
  model,
  downloadProgress,
  isDownloadInterrupted = false,
  onPress,
}) => {
  const { colors } = useStyled();
  const { t } = useTranslation();
  const { name, parameterCountBillions, sizeGB, pipeline, tags, family } =
    model;
  const ramGB = useDeviceRamGB();
  const isDownloading = downloadProgress !== undefined;
  const isInterrupted = isDownloading && isDownloadInterrupted;
  const interruptedLabel = t('components.modelCard.downloadInterrupted');
  const isHeavyProcessing =
    sizeGB > HEAVY_PROCESSING_SIZE_GB &&
    (ramGB === undefined || ramGB < TWELVE_GB_PHONE_MIN_RAM_GB);
  const FamilyIcon = getFamilyIcon(family);
  const showDownloadIcon = !isDownloaded && !isSelected && !deleteMode;
  const icon = getPipelineIcon(pipeline);

  const handlePress = useCallback(() => {
    onPress?.(model);
  }, [onPress, model]);

  const downloadIosIcon: IosIconName = isInterrupted
    ? 'play.circle'
    : isDownloading
      ? 'arrow.down.circle.dotted'
      : 'arrow.down.circle';
  const downloadAndroidIcon: AndroidIconName = isInterrupted
    ? 'play_circle'
    : isDownloading
      ? 'downloading'
      : 'download';

  const parameterLabel = parameterCountLabel(parameterCountBillions);

  return (
    <Pressable
      onPress={handlePress}
      accessibilityRole="button"
      accessibilityLabel={isInterrupted ? `${name}, ${interruptedLabel}` : name}
      style={({ pressed }) => [{ opacity: pressed ? 0.7 : 1 }, style]}
    >
      <View style={getContainerStyle({ isSelected, bordered, colors })}>
        <View style={styles.headerContainer}>
          {FamilyIcon && (
            <View style={styles.logoContainer}>
              <FamilyIcon
                width={LOGO_SIZE}
                height={LOGO_SIZE}
                color={colors.onSurface}
              />
            </View>
          )}

          <View style={styles.headingContainer}>
            <View style={styles.nameContainer}>
              <Text
                variant="h4"
                bold
                numberOfLines={1}
                style={styles.modelContainer}
              >
                {name}
              </Text>
              {parameterLabel && (
                <Text
                  variant="body1"
                  bold
                  style={{ color: colors.onSurfaceVariant }}
                >
                  {`(${parameterLabel})`}
                </Text>
              )}
            </View>
            <View style={styles.pipelineContainer}>
              <PlatformIcon
                iosIconName={icon.iosIconName}
                androidIconName={icon.androidIconName}
                size={fontSizes.caption}
                color={colors.onSurface}
              />
              <Text
                variant="body2"
                numberOfLines={1}
                style={[
                  styles.pipelineLabel,
                  { color: colors.onSurfaceVariant },
                ]}
              >
                {pipelineLabel[pipeline]}
              </Text>
              {isInterrupted && (
                <Text variant="body2" bold style={{ color: colors.primary }}>
                  {interruptedLabel}
                </Text>
              )}
              {isDownloading && (
                <Text
                  variant="body2"
                  style={{ color: colors.onSurfaceVariant }}
                >
                  {`${Math.round(downloadProgress * 100)}%`}
                </Text>
              )}
            </View>
          </View>

          {deleteMode && (
            <PlatformIcon
              iosIconName="trash"
              androidIconName="delete"
              size={ACTION_ICON_SIZE}
              color={colors.dangerSurface}
            />
          )}
          {!deleteMode && isSelected && (
            <PlatformIcon
              iosIconName="checkmark.circle.fill"
              androidIconName="check_circle"
              size={ACTION_ICON_SIZE}
              color={colors.successSurface}
            />
          )}
          {showDownloadIcon && (
            <PlatformIcon
              iosIconName={downloadIosIcon}
              androidIconName={downloadAndroidIcon}
              size={ACTION_ICON_SIZE}
              color={colors.primary}
            />
          )}
        </View>

        {isDownloading ? (
          <ProgressBar progress={downloadProgress} />
        ) : (
          <View style={styles.tagsContainer}>
            {isSystemModel(model) ? (
              <Tag label={t('components.modelCard.builtIn')} />
            ) : (
              <Tag
                iosIconName="internaldrive"
                androidIconName="hard_drive"
                label={modelSizeLabel(sizeGB)}
              />
            )}
            <ModelFeatureTags model={model} />
            {isHeavyProcessing && (
              <Tag
                iosIconName="cpu"
                androidIconName="memory"
                variant="warning"
                label={t('components.modelCard.heavyProcessing')}
              />
            )}
            {tags.map(tag => (
              <Tag key={tag} label={catalogueTagLabel(tag, t)} />
            ))}
          </View>
        )}
      </View>
    </Pressable>
  );
};

export const ModelCard = React.memo(ModelCardView);
