import React from 'react';
import { Alert } from 'react-native';
import { render, fireEvent, act } from '@testing-library/react-native';
import { trigger } from 'react-native-haptic-feedback';

// Before the hooks mock: it loads the real hooks, and useDeleteConversation
// must bind to the mocked repositories.
import {
  mockDeleteConversation,
  mockPinConversation,
  mockRenameConversation,
} from 'jest/mock/repositories';
import { mockSetAppState } from 'jest/mock/database';
import { mockUseAppState, mockUseConversations } from 'jest/mock/hooks';
import { buildConversation } from 'jest/factories/conversation';
import { AiServiceProvider } from 'services';
import { lightColors } from 'style';

import { ConversationsList } from '../ConversationsList';

jest.unmock('../ConversationsList');

// The shared MenuView mock is a Fragment wrapper, which leaves nothing to find;
// a host mock keeps each row's menu (and its props) queryable here.
jest.mock('@react-native-menu/menu', () => ({ MenuView: 'MenuView' }));

const mockTrigger = trigger as jest.Mock;

const renderWithProvider = (ui: React.ReactElement) =>
  render(<AiServiceProvider>{ui}</AiServiceProvider>);

beforeEach(() => {
  mockUseConversations.mockReturnValue({ conversations: [] });
  mockUseAppState.mockReturnValue({});
  mockSetAppState.mockClear();
});

test('renders the conversations', async () => {
  mockUseConversations.mockReturnValue({
    conversations: [buildConversation(1), buildConversation(2)],
  });

  const screen = await renderWithProvider(
    <ConversationsList onSelect={jest.fn()} />,
  );

  expect(screen.getByText('Conversation 1')).toBeTruthy();
  expect(screen.getByText('Conversation 2')).toBeTruthy();
});

test('renders the conversation in use in bold', async () => {
  mockUseAppState.mockReturnValue({ conversationIdInUse: 2 });
  mockUseConversations.mockReturnValue({
    conversations: [buildConversation(1), buildConversation(2)],
  });

  const screen = await renderWithProvider(
    <ConversationsList onSelect={jest.fn()} />,
  );

  expect(screen.getByText('Conversation 2').props.bold).toBe(true);
  expect(screen.getByText('Conversation 1').props.bold).toBe(false);
});

test('marks no conversation as selected when the chat is not shown', async () => {
  mockUseAppState.mockReturnValue({ conversationIdInUse: 2 });
  mockUseConversations.mockReturnValue({
    conversations: [buildConversation(1), buildConversation(2)],
  });

  const screen = await renderWithProvider(
    <ConversationsList onSelect={jest.fn()} showSelection={false} />,
  );

  expect(screen.getByText('Conversation 2').props.bold).toBe(false);
});

test('narrows the list to titles containing the search query', async () => {
  mockUseConversations.mockReturnValue({
    conversations: [
      { ...buildConversation(1), title: 'Paris trip' },
      { ...buildConversation(2), title: 'Groceries' },
    ],
  });

  const screen = await renderWithProvider(
    <ConversationsList onSelect={jest.fn()} searchQuery="  PARIS " />,
  );

  expect(screen.getByText('Paris trip')).toBeTruthy();
  expect(screen.queryByText('Groceries')).toBeNull();
});

test('says nothing matched when the search finds no conversation', async () => {
  mockUseConversations.mockReturnValue({
    conversations: [buildConversation(1)],
  });

  const screen = await renderWithProvider(
    <ConversationsList onSelect={jest.fn()} searchQuery="zzz" />,
  );

  expect(
    screen.getByText('components.conversationsList.noResults'),
  ).toBeTruthy();
});

test('renders the empty state when there are no conversations', async () => {
  const screen = await renderWithProvider(
    <ConversationsList onSelect={jest.fn()} />,
  );

  expect(
    screen.getByText('components.conversationsList.noConversations'),
  ).toBeTruthy();
});

test('pressing a conversation opens it and closes the drawer', async () => {
  const onSelect = jest.fn();
  // Belongs to a different model than any in use, so both ids must be set.
  const conversation = buildConversation(2, { modelId: 7 });
  mockUseConversations.mockReturnValue({
    conversations: [buildConversation(1), conversation],
  });

  const screen = await renderWithProvider(
    <ConversationsList onSelect={onSelect} />,
  );
  await fireEvent.press(screen.getByText('Conversation 2'));

  expect(mockSetAppState).toHaveBeenCalledWith({
    modelIdInUse: 7,
    conversationIdInUse: 2,
  });
  expect(onSelect).toHaveBeenCalled();
});

describe('long press menu', () => {
  const queryMenus = (screen: Awaited<ReturnType<typeof render>>) =>
    screen.container.queryAll(node => node.type === 'MenuView');
  const leafActions = (actions: any[]) =>
    actions.flatMap(action => action.subactions ?? [action]);
  const rowOf = (screen: Awaited<ReturnType<typeof render>>, title: string) =>
    screen.getByRole('button', { name: new RegExp(title) });

  const renderList = () =>
    render(
      <AiServiceProvider>
        <ConversationsList onSelect={jest.fn()} />
      </AiServiceProvider>,
    );

  // Opens the second conversation's menu, picks `event`, then closes it, the
  // order Android reports them in.
  const pick = async (
    screen: Awaited<ReturnType<typeof render>>,
    event: string,
  ) => {
    const menu = queryMenus(screen)[1];
    await act(async () => menu.props.onOpenMenu());
    await act(async () => menu.props.onPressAction({ nativeEvent: { event } }));
    await act(async () => menu.props.onCloseMenu());
  };

  let alertSpy: jest.SpyInstance;
  let promptSpy: jest.SpyInstance;

  beforeEach(() => {
    mockUseConversations.mockReturnValue({
      conversations: [
        buildConversation(1, { isPinned: true }),
        buildConversation(2),
      ],
    });
    alertSpy = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
    promptSpy = jest.spyOn(Alert, 'prompt').mockImplementation(() => {});
    mockDeleteConversation.mockReset().mockResolvedValue(undefined);
    mockRenameConversation.mockClear();
    mockPinConversation.mockClear();
    mockTrigger.mockClear();
  });

  afterEach(() => {
    alertSpy.mockRestore();
    promptSpy.mockRestore();
  });

  test('marks pinned conversations with a pin', async () => {
    const screen = await renderList();

    expect(
      screen.getAllByLabelText('components.conversationsList.pinned'),
    ).toHaveLength(1);
  });

  test('offers pin, rename and delete, or unpin once pinned', async () => {
    const screen = await renderList();
    const [pinned, unpinned] = queryMenus(screen);

    expect(leafActions(pinned.props.actions).map(a => a.id)).toEqual([
      'unpin',
      'rename',
      'delete',
    ]);
    expect(leafActions(unpinned.props.actions).map(a => a.id)).toEqual([
      'pin',
      'rename',
      'delete',
    ]);
  });

  test('a press the menu took over does not open the conversation', async () => {
    const onSelect = jest.fn();
    const screen = await render(
      <AiServiceProvider>
        <ConversationsList onSelect={onSelect} />
      </AiServiceProvider>,
    );
    const menu = queryMenus(screen)[1];
    const row = rowOf(screen, 'Conversation 2');

    // A slightly short long press: the menu starts, then the finger lifts.
    await fireEvent(row, 'pressIn');
    await act(async () => menu.props.onOpenMenu());
    await fireEvent.press(row);

    expect(onSelect).not.toHaveBeenCalled();
    expect(mockSetAppState).not.toHaveBeenCalled();

    // The next tap is a tap again.
    await act(async () => menu.props.onCloseMenu());
    await fireEvent(row, 'pressIn');
    await fireEvent.press(row);

    expect(onSelect).toHaveBeenCalledTimes(1);
  });

  test('opening the menu buzzes and greys the row until it closes', async () => {
    const screen = await renderList();
    const menu = queryMenus(screen)[1];

    await act(async () => menu.props.onOpenMenu());

    expect(mockTrigger).toHaveBeenCalledWith('impactMedium');
    expect(rowOf(screen, 'Conversation 2')).toHaveStyle({
      backgroundColor: lightColors.surfaceContainer,
    });

    // iOS: the grey goes as the menu starts closing, not after.
    await act(async () => menu.props.onWillCloseMenu());

    expect(rowOf(screen, 'Conversation 2')).toHaveStyle({
      backgroundColor: 'transparent',
    });
  });

  test('a picked action keeps the row grey while the menu closes', async () => {
    const screen = await renderList();
    const menu = queryMenus(screen)[1];

    await act(async () => menu.props.onOpenMenu());
    await act(async () =>
      menu.props.onPressAction({ nativeEvent: { event: 'delete' } }),
    );
    await act(async () => menu.props.onWillCloseMenu());
    await act(async () => menu.props.onCloseMenu());

    expect(rowOf(screen, 'Conversation 2')).toHaveStyle({
      backgroundColor: lightColors.surfaceContainer,
    });
  });

  test('delete asks first, and keeps the row grey until answered', async () => {
    const screen = await renderList();
    await pick(screen, 'delete');

    expect(alertSpy).toHaveBeenCalledTimes(1);
    expect(mockDeleteConversation).not.toHaveBeenCalled();
    expect(rowOf(screen, 'Conversation 2')).toHaveStyle({
      backgroundColor: lightColors.surfaceContainer,
    });

    const buttons = alertSpy.mock.calls[0][2];
    const confirm = buttons.find((b: any) => b.style === 'destructive');
    await act(async () => confirm.onPress());

    expect(mockDeleteConversation).toHaveBeenCalledWith(2);
  });

  test('waits for the menu to close before asking, in either order', async () => {
    const screen = await renderList();
    const menu = queryMenus(screen)[1];

    await act(async () => menu.props.onOpenMenu());
    await act(async () => menu.props.onCloseMenu());
    await act(async () =>
      menu.props.onPressAction({ nativeEvent: { event: 'delete' } }),
    );

    expect(alertSpy).toHaveBeenCalledTimes(1);
  });

  test('rename prompts with the current title and saves the new one', async () => {
    const screen = await renderList();
    await pick(screen, 'rename');

    expect(promptSpy).toHaveBeenCalledTimes(1);
    const [, , buttons, type, defaultValue] = promptSpy.mock.calls[0];
    expect(type).toBe('plain-text');
    expect(defaultValue).toBe('Conversation 2');

    const save = buttons.find((b: any) => b.style !== 'cancel');
    await act(async () => save.onPress('  Trip plans '));

    expect(mockRenameConversation).toHaveBeenCalledWith(2, 'Trip plans');
    expect(rowOf(screen, 'Trip plans|Conversation 2')).toHaveStyle({
      backgroundColor: 'transparent',
    });
  });

  test('pin pins the conversation', async () => {
    const screen = await renderList();
    await pick(screen, 'pin');

    expect(mockPinConversation).toHaveBeenCalledWith(2);
  });
});
