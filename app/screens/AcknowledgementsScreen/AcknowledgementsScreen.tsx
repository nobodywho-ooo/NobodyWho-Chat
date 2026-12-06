import React, { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, Platform } from 'react-native';
import {
  Button,
  ProgressView,
  Section,
  Text as SwiftUIText,
} from '@expo/ui/swift-ui';
import { foregroundStyle } from '@expo/ui/swift-ui/modifiers';
import { useTranslation } from 'react-i18next';
import {
  APP_LICENCES,
  fetchModelLicences,
  log,
  openExternalUrl,
  WEB_SEARCH_PROVIDERS,
} from 'helpers';
import { useStyled } from 'hooks';
import {
  ErrorView,
  HeaderScrollView,
  ListItem,
  NativeForm,
  NativeFormRow,
  Text,
} from 'components';
import { Spacings } from 'style';
import { ModelLicence } from 'types';

import styles from './AcknowledgementsScreen.styles';

type ModelLicences = ModelLicence[] | 'loading' | 'failed';

export const AcknowledgementsScreen: React.FC = () => {
  const { t } = useTranslation();
  const { colors } = useStyled();
  const [modelLicences, setModelLicences] = useState<ModelLicences>('loading');

  const load = useCallback(() => {
    let isStale = false;
    setModelLicences('loading');

    fetchModelLicences()
      .then(licences => !isStale && setModelLicences(licences))
      .catch(error => {
        log('AcknowledgementsScreen fetchModelLicences', error);
        if (!isStale) {
          setModelLicences('failed');
        }
      });

    return () => {
      isStale = true;
    };
  }, []);

  useEffect(load, [load]);

  const renderModelLicences = () => {
    if (modelLicences === 'loading') {
      return (
        <ActivityIndicator style={styles.spinner} color={colors.primary} />
      );
    }

    if (modelLicences === 'failed') {
      return (
        <ErrorView
          message={t('screens.acknowledgements.loadFailed')}
          onRetry={load}
          paddingVertical={Spacings.lg}
          alignLeft
        />
      );
    }

    return modelLicences.map(licence => (
      <ListItem
        key={licence.id}
        title={licence.modelName}
        subtitle={licence.licenceType}
        accessibilityRole="link"
        external
        onPress={() => openExternalUrl(licence.url)}
      />
    ));
  };

  if (Platform.OS === 'ios') {
    const sectionHeader = (key: string) => (
      <SwiftUIText>{t(`screens.acknowledgements.${key}`)}</SwiftUIText>
    );

    const renderNativeModelLicences = () => {
      if (modelLicences === 'loading') {
        return <ProgressView />;
      }

      if (modelLicences === 'failed') {
        return (
          <>
            <SwiftUIText modifiers={[foregroundStyle('secondary')]}>
              {t('screens.acknowledgements.loadFailed')}
            </SwiftUIText>
            <Button label={t('common.retry')} onPress={load} />
          </>
        );
      }

      return modelLicences.map(licence => (
        <NativeFormRow
          key={licence.id}
          title={licence.modelName}
          value={licence.licenceType}
          external
          onPress={() => openExternalUrl(licence.url)}
        />
      ));
    };

    return (
      <NativeForm>
        <Section header={sectionHeader('models')}>
          {renderNativeModelLicences()}
        </Section>
        <Section header={sectionHeader('others')}>
          {APP_LICENCES.map(licence => (
            <NativeFormRow
              key={licence.titleKey}
              title={t(licence.titleKey)}
              value={licence.licenceType}
              external
              onPress={() => openExternalUrl(licence.url)}
            />
          ))}
        </Section>
        <Section header={sectionHeader('searchProviders')}>
          {WEB_SEARCH_PROVIDERS.map(provider => (
            <NativeFormRow
              key={provider.name}
              title={provider.name}
              external
              onPress={() => openExternalUrl(provider.url)}
            />
          ))}
        </Section>
      </NativeForm>
    );
  }

  return (
    <HeaderScrollView
      style={[styles.container, { backgroundColor: colors.surface }]}
      contentContainerStyle={[styles.content, { paddingBottom: Spacings.xl }]}
    >
      <Text variant="h3" style={styles.heading}>
        {t('screens.acknowledgements.models')}
      </Text>
      {renderModelLicences()}
      <Text variant="h3" style={[styles.heading, styles.sectionHeader]}>
        {t('screens.acknowledgements.others')}
      </Text>
      {APP_LICENCES.map(licence => (
        <ListItem
          key={licence.titleKey}
          title={t(licence.titleKey)}
          subtitle={licence.licenceType}
          accessibilityRole="link"
          external
          onPress={() => openExternalUrl(licence.url)}
        />
      ))}
      <Text variant="h3" style={[styles.heading, styles.sectionHeader]}>
        {t('screens.acknowledgements.searchProviders')}
      </Text>
      {WEB_SEARCH_PROVIDERS.map(provider => (
        <ListItem
          key={provider.name}
          title={provider.name}
          subtitle={t(provider.usageKey)}
          accessibilityRole="link"
          external
          onPress={() => openExternalUrl(provider.url)}
        />
      ))}
    </HeaderScrollView>
  );
};
