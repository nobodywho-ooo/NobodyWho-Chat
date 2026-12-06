import React, { useEffect, useState } from 'react';
import { Alert, Platform } from 'react-native';
import { router } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { getVersion, getBuildNumber } from 'react-native-device-info';
import {
  FEEDBACK_EMAIL,
  getIOSVersion,
  openExternalUrl,
  openFeedbackEmail,
} from 'helpers';
import { useStyled } from 'hooks';
import { HeaderScrollView, ListItem, Text } from 'components';
import { Spacings } from 'style';
import { Routes } from 'navigation';

import { LinksSheet } from './components/LinksSheet/LinksSheet';
import { SettingsForm } from './components/SettingsForm/SettingsForm';
import type { SettingsSection } from './SettingsScreen.types';
import styles from './SettingsScreen.styles';

const ACKNOWLEDGEMENTS_IOS_ICON =
  getIOSVersion() >= 18 ? 'checkmark.seal.text.page' : 'checkmark.seal.fill';

const NOBODYWHO_GITHUB_URL = 'https://github.com/nobodywho-ooo/nobodywho';

const RATE_APP_URL = Platform.select({
  ios: 'https://apps.apple.com/app/id6781001350?action=write-review',
  default: 'https://play.google.com/store/apps/details?id=ai.nobodywho.mobile',
});

const APP_NAME = 'Local AI by NobodyWho';

export const SettingsScreen: React.FC = () => {
  const { t } = useTranslation();
  const { colors } = useStyled();
  const [appInfo, setAppInfo] = useState('');
  const [linksVisible, setLinksVisible] = useState(false);

  useEffect(() => {
    const version = getVersion();
    const buildNumber = getBuildNumber();

    setAppInfo(`version ${version} • build ${buildNumber}`);
  }, []);

  const sendFeedback = async () => {
    if (await openFeedbackEmail()) {
      return;
    }
    Alert.alert(
      t('screens.settings.feedbackUnavailableTitle'),
      t('screens.settings.feedbackUnavailableMessage', {
        email: FEEDBACK_EMAIL,
      }),
    );
  };

  const sections: SettingsSection[] = [
    {
      key: 'app',
      title: t('screens.settings.app'),
      rows: [
        {
          key: 'customize',
          title: t('screens.settings.customize'),
          subtitle: t('screens.settings.customizeSubtitle'),
          iosIconName: 'slider.horizontal.3',
          androidIconName: 'tune',
          iconColor: colors.primary,
          onPress: () => router.push(Routes.customizeAssistant),
        },
        {
          key: 'language',
          title: t('screens.settings.language'),
          subtitle: t('screens.settings.languageSubtitle'),
          iosIconName: 'character.bubble',
          androidIconName: 'translate',
          iconColor: colors.primary,
          onPress: () => router.push(Routes.language),
        },
        {
          key: 'feedback',
          title: t('screens.settings.feedback'),
          subtitle: t('screens.settings.feedbackSubtitle'),
          iosIconName: 'envelope',
          androidIconName: 'mail',
          iconColor: colors.primary,
          onPress: sendFeedback,
        },
        {
          key: 'rate-app',
          title: t('screens.settings.rateApp'),
          subtitle: t('screens.settings.rateAppSubtitle'),
          iosIconName: 'star',
          androidIconName: 'star',
          iconColor: colors.primary,
          onPress: () => openExternalUrl(RATE_APP_URL),
        },
      ],
    },
    {
      key: 'about',
      title: t('screens.settings.about'),
      rows: [
        {
          key: 'nobodywho-github',
          title: t('screens.settings.nobodywhoGithub'),
          subtitle: t('screens.settings.nobodywhoGithubSubtitle'),
          iosIconName: 'chevron.left.forwardslash.chevron.right',
          androidIconName: 'code',
          iconColor: colors.secondary,
          onPress: () => openExternalUrl(NOBODYWHO_GITHUB_URL),
        },
        {
          key: 'links',
          title: t('screens.settings.links'),
          subtitle: t('screens.settings.linksSubtitle'),
          iosIconName: 'link',
          androidIconName: 'link',
          iconColor: colors.secondary,
          onPress: () => setLinksVisible(true),
        },
        {
          key: 'terms',
          title: t('screens.settings.terms'),
          subtitle: t('screens.settings.termsSubtitle'),
          iosIconName: 'doc.text',
          androidIconName: 'description',
          iconColor: colors.secondary,
          onPress: () => router.push(Routes.terms),
        },
        {
          key: 'privacy-policy',
          title: t('screens.settings.privacyPolicy'),
          subtitle: t('screens.settings.privacyPolicySubtitle'),
          iosIconName: 'lock.shield',
          androidIconName: 'privacy_tip',
          iconColor: colors.secondary,
          onPress: () => router.push(Routes.privacyPolicy),
        },
        {
          key: 'acknowledgements',
          title: t('screens.settings.acknowledgements'),
          subtitle: t('screens.settings.acknowledgementsSubtitle'),
          iosIconName: ACKNOWLEDGEMENTS_IOS_ICON,
          androidIconName: 'license',
          iconColor: colors.secondary,
          onPress: () => router.push(Routes.acknowledgements),
        },
      ],
    },
  ];

  const linksSheet = (
    <LinksSheet visible={linksVisible} onClose={() => setLinksVisible(false)} />
  );

  if (Platform.OS === 'ios') {
    return (
      <>
        <SettingsForm
          sections={sections}
          footerTitle={APP_NAME}
          footerSubtitle={appInfo}
        />
        {linksSheet}
      </>
    );
  }

  return (
    <HeaderScrollView
      style={[styles.container, { backgroundColor: colors.surface }]}
      contentContainerStyle={{ paddingBottom: Spacings.xl }}
    >
      {sections.map((section, index) => (
        <React.Fragment key={section.key}>
          <Text style={index > 0 && styles.sectionHeader}>{section.title}</Text>
          {section.rows.map(({ key, ...row }) => (
            <ListItem key={key} {...row} />
          ))}
        </React.Fragment>
      ))}
      <Text variant="h3" bold style={styles.appName}>
        {APP_NAME}
      </Text>
      <Text variant="body2" style={styles.appInfo}>
        {appInfo}
      </Text>
      {linksSheet}
    </HeaderScrollView>
  );
};
