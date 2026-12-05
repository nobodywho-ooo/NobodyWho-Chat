import React, { ReactNode } from 'react';
import { act, renderHook } from '@testing-library/react-native';

import { renderEmptyHeaderTitle } from '../MenuHeader';
import { SidebarContext } from '../Sidebar';
import {
  VoicePreferencesProvider,
  useVoiceHeaderOptions,
  useVoicePreferences,
  useVoiceToolbar,
} from '../VoiceHeader';

type Element = React.ReactElement<
  Record<string, unknown> & { onPress?: () => void }
>;

const wrapper = ({ children }: { children: ReactNode }) => (
  <SidebarContext.Provider
    value={{
      isSidebarLayout: false,
      isSidebarOpen: false,
      setSidebarOpen: jest.fn(),
    }}
  >
    <VoicePreferencesProvider>{children}</VoicePreferencesProvider>
  </SidebarContext.Provider>
);

// The chat layout passes these to its <Stack.Screen> on the voice tab.
const renderVoiceHeader = () =>
  renderHook(
    () => ({
      options: useVoiceHeaderOptions(),
      toolbar: useVoiceToolbar() as Element | null,
      preferences: useVoicePreferences(),
    }),
    { wrapper },
  );

const buttonOf = (toolbar: Element | null) =>
  React.Children.toArray(toolbar?.props.children as ReactNode)[0] as
    Element | undefined;

test('no preferences button while the screen does not allow them', async () => {
  const { result } = await renderVoiceHeader();

  expect(result.current.toolbar).toBeNull();
  expect(result.current.options.title).toBe('');
});

// UIKit collapses an empty bar: the header height shared with the chat tab
// dropped to 24 pt on the iPhone Duo, whose vertical bar holds the menu button.
test('the bar always holds a title, an empty one where there is nothing to show', async () => {
  const { result } = await renderVoiceHeader();

  expect(result.current.options.headerTitle).toBe(renderEmptyHeaderTitle);

  await act(() => result.current.preferences.setCanOpenPreferences(true));
  await act(() => result.current.preferences.openPreferences());

  expect(result.current.options.headerTitle).toBeUndefined();
  expect(result.current.options.title).toBe(
    'screens.voiceAssistant.preferences',
  );
});

test('the preferences button sits on the right of the header', async () => {
  const { result } = await renderVoiceHeader();

  await act(() => result.current.preferences.setCanOpenPreferences(true));

  expect(result.current.toolbar?.props.placement).toBe('right');
  const button = buttonOf(result.current.toolbar);
  expect(button?.props.icon).toBe('gearshape');
  expect(button?.props.children).toBe('screens.voiceAssistant.preferences');
  expect(result.current.options.title).toBe('');
});

test('open preferences put their title in the header and a close button in place of the preferences button', async () => {
  const { result } = await renderVoiceHeader();

  await act(() => result.current.preferences.setCanOpenPreferences(true));
  await act(() => buttonOf(result.current.toolbar)?.props.onPress?.());

  expect(result.current.preferences.showPreferences).toBe(true);
  expect(result.current.options.title).toBe(
    'screens.voiceAssistant.preferences',
  );
  const button = buttonOf(result.current.toolbar);
  expect(button?.props.icon).toBe('xmark');

  await act(() => button?.props.onPress?.());

  expect(result.current.preferences.showPreferences).toBe(false);
  expect(buttonOf(result.current.toolbar)?.props.icon).toBe('gearshape');
});

test('a turn starting takes the preferences down for good', async () => {
  const { result } = await renderVoiceHeader();

  await act(() => result.current.preferences.setCanOpenPreferences(true));
  await act(() => result.current.preferences.openPreferences());
  await act(() => result.current.preferences.setCanOpenPreferences(false));
  await act(() => result.current.preferences.setCanOpenPreferences(true));

  expect(result.current.preferences.showPreferences).toBe(false);
});
