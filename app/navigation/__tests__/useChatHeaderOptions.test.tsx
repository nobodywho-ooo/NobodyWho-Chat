import React, { ReactNode } from 'react';
import { renderHook } from '@testing-library/react-native';

import {
  mockUseAppState,
  mockUseConversations,
  mockUseModels,
} from 'jest/mock/hooks';
import { buildConversation } from 'jest/factories/conversation';
import { buildModel } from 'jest/factories/model';
import { AiServiceProvider } from 'services';

import {
  renderChatHeaderTitle,
  useChatHeaderOptions,
  useChatToolbar,
} from '../ChatHeader';
import { useMenuHeaderOptions, useMenuToolbar } from '../MenuHeader';
import { SidebarContext } from '../Sidebar';

interface SidebarState {
  isSidebarLayout: boolean;
  isSidebarOpen: boolean;
}

const PHONE: SidebarState = { isSidebarLayout: false, isSidebarOpen: false };

const wrapperFor =
  (sidebar: SidebarState) =>
  ({ children }: { children: ReactNode }) => (
    <AiServiceProvider>
      <SidebarContext.Provider
        value={{ ...sidebar, setSidebarOpen: jest.fn() }}
      >
        {children}
      </SidebarContext.Provider>
    </AiServiceProvider>
  );

// The chat layout passes these to its <Stack.Screen>: the header options, the
// menu toolbar (left) and the More toolbar (right).
const renderChatHeader = (sidebar: SidebarState) =>
  renderHook(
    () => ({
      options: useChatHeaderOptions(),
      menuToolbar: useMenuToolbar(),
      chatToolbar: useChatToolbar(),
    }),
    { wrapper: wrapperFor(sidebar) },
  );

type Element = React.ReactElement<Record<string, unknown>>;

const asElement = (element: React.ReactElement | null) =>
  element as Element | null;

const children = (element: React.ReactElement | null | undefined) =>
  React.Children.toArray(
    (element as Element | null | undefined)?.props.children as ReactNode,
  ) as Element[];

const typeName = (element: Element) =>
  (element.type as { displayName?: string }).displayName;

beforeEach(() => {
  mockUseAppState.mockReturnValue({ modelIdInUse: 1, conversationIdInUse: 5 });
  mockUseModels.mockReturnValue({ models: [buildModel(1)] });
  mockUseConversations.mockReturnValue({
    conversations: [buildConversation(5)],
  });
});

test('on phones the menu button is a native bar item (iPhone Duo moves it into the vertical bar)', async () => {
  const { result } = await renderChatHeader(PHONE);
  const toolbar = asElement(result.current.menuToolbar);

  expect(toolbar?.props.placement).toBe('left');
  const [button] = children(toolbar);
  expect(typeName(button)).toBe('StackToolbarButton');
  expect(button.props.icon).toBe('line.3.horizontal');
  expect(result.current.options.headerLeft).toBeUndefined();
});

test('with the sidebar hidden, its toggle is a header view with its own glass, kept top left beside the model name', async () => {
  const { result } = await renderChatHeader({
    isSidebarLayout: true,
    isSidebarOpen: false,
  });

  const [view] = children(result.current.menuToolbar);
  expect(typeName(view)).toBe('StackToolbarView');
  expect(view.props.hidesSharedBackground).toBe(true);
});

test('with the sidebar shown, there is no menu button at all', async () => {
  const { result } = await renderChatHeader({
    isSidebarLayout: true,
    isSidebarOpen: true,
  });

  expect(result.current.menuToolbar).toBeNull();
  expect(result.current.options.headerLeft).toBeUndefined();
});

test('the More menu groups new / pin + rename / delete', async () => {
  const { result } = await renderChatHeader(PHONE);
  const toolbar = asElement(result.current.chatToolbar);

  expect(toolbar?.props.placement).toBe('right');
  const [menu] = children(toolbar);
  expect(menu.props).toEqual(
    expect.objectContaining({ icon: 'ellipsis', disabled: false }),
  );

  const sections = children(menu).filter(
    child => typeName(child) === 'StackToolbarMenu',
  );
  expect(sections.map(section => section.props.inline)).toEqual([
    true,
    true,
    true,
  ]);
  expect(
    sections.map(section => children(section).map(action => action.props.icon)),
  ).toEqual([['plus.bubble'], ['pin', 'pencil'], ['trash']]);
  expect(children(sections[2])[0].props.destructive).toBe(true);
});

test('the More menu is disabled without a conversation', async () => {
  mockUseAppState.mockReturnValue({
    modelIdInUse: 1,
    conversationIdInUse: undefined,
  });
  const { result } = await renderChatHeader(PHONE);

  const [menu] = children(result.current.chatToolbar);
  expect(menu.props.disabled).toBe(true);
});

test('the model name is the header title from the first render', async () => {
  const { result } = await renderChatHeader(PHONE);

  expect(result.current.options.headerTitle).toBe(renderChatHeaderTitle);
});

test('the models and settings headers share the menu button, with their own title', async () => {
  const { result } = await renderHook(
    () => ({
      options: useMenuHeaderOptions('Models'),
      toolbar: useMenuToolbar(),
    }),
    { wrapper: wrapperFor(PHONE) },
  );

  expect(result.current.options.title).toBe('Models');
  const [button] = children(result.current.toolbar);
  expect(button.props.icon).toBe('line.3.horizontal');
});
