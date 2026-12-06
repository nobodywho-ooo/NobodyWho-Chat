import type { AndroidIconName, IosIconName } from 'types';

export interface SettingsRow {
  key: string;
  title: string;
  subtitle: string;
  iosIconName: IosIconName;
  androidIconName: AndroidIconName;
  iconColor: string;
  onPress: () => void;
}

export interface SettingsSection {
  key: string;
  title: string;
  rows: readonly SettingsRow[];
}
