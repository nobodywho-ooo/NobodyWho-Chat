import React, {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  FC,
} from 'react';
import { Alert, FlatList, ListRenderItem } from 'react-native';
import { useTranslation } from 'react-i18next';
import { RenameConversationDialog, Text } from 'components';
import { setAppState } from 'database';
import {
  useAppState,
  useConversations,
  useDeleteConversation,
  useDeleteModelConversations,
  useStyled,
  useSystemModelStates,
} from 'hooks';
import { capitalize, haptics, isIOS, log } from 'helpers';
import {
  pinConversation,
  renameConversation,
  unpinConversation,
} from 'repositories';
import {
  downloadSystemModel,
  isModelUsable,
  systemModelUnavailableText,
} from 'services';
import { Conversation } from 'types';

import {
  ConversationListItem,
  type ConversationMenuAction,
} from '../ConversationListItem/ConversationListItem';
import styles from './ConversationsList.styles';

const RELEASE_DELAY_AFTER_MENU_CLOSE_MS = 300;

interface PendingAction {
  conversation: Conversation;
  action: ConversationMenuAction;
}

interface ConversationsListProps {
  onSelect: () => void;
  bottomInset?: number;
  showSelection?: boolean;
  searchQuery?: string;
}

export const ConversationsList: FC<ConversationsListProps> = ({
  onSelect,
  bottomInset = 0,
  showSelection = true,
  searchQuery = '',
}) => {
  const { t } = useTranslation();
  const { colors } = useStyled();
  const { conversations } = useConversations();
  const { conversationIdInUse } = useAppState();
  const deleteConversation = useDeleteConversation();
  const deleteModelConversations = useDeleteModelConversations();
  const systemModelStates = useSystemModelStates();
  const selectedId = showSelection ? conversationIdInUse : undefined;

  const query = searchQuery.trim().toLocaleLowerCase();
  const visibleConversations = useMemo(
    () =>
      query
        ? conversations.filter(({ title }) =>
            title.toLocaleLowerCase().includes(query),
          )
        : conversations,
    [conversations, query],
  );

  const [highlightedId, setHighlightedId] = useState<number>();
  const [renaming, setRenaming] = useState<Conversation>();

  const pendingActionRef = useRef<PendingAction | undefined>(undefined);
  const isMenuClosedRef = useRef(true);
  const releaseTimerRef = useRef<ReturnType<typeof setTimeout> | undefined>(
    undefined,
  );

  useEffect(() => () => clearTimeout(releaseTimerRef.current), []);

  const release = useCallback(() => {
    clearTimeout(releaseTimerRef.current);
    setHighlightedId(undefined);
  }, []);

  const confirmDelete = useCallback(
    (conversation: Conversation) => {
      Alert.alert(
        t('components.conversationsList.deleteTitle'),
        t('components.conversationsList.deleteMessage'),
        [
          { text: t('common.cancel'), style: 'cancel', onPress: release },
          {
            text: t('components.conversationsList.delete'),
            style: 'destructive',
            onPress: async () => {
              await deleteConversation(conversation.id);
              release();
            },
          },
        ],
        { cancelable: true, onDismiss: release },
      );
    },
    [t, release, deleteConversation],
  );

  const explainUnusable = useCallback(
    (conversation: Conversation) => {
      const { modelId } = conversation;
      const { title, message } = systemModelUnavailableText(
        t,
        modelId,
        systemModelStates[modelId],
      );
      const count = conversations.filter(
        candidate => candidate.modelId === modelId,
      ).length;

      Alert.alert(
        title,
        message,
        [
          { text: t('common.cancel'), style: 'cancel' },
          ...(systemModelStates[modelId]?.availability === 'downloadable'
            ? [
                {
                  text: t('components.conversationsList.download'),
                  onPress: () => {
                    downloadSystemModel(modelId);
                  },
                },
              ]
            : []),
          {
            text: t('components.conversationsList.deleteAll', { count }),
            style: 'destructive',
            onPress: () => deleteModelConversations(modelId),
          },
        ],
        { cancelable: true },
      );
    },
    [t, systemModelStates, conversations, deleteModelConversations],
  );

  const handleConversationPress = useCallback(
    (conversation: Conversation) => {
      if (!isModelUsable(conversation.modelId, systemModelStates)) {
        explainUnusable(conversation);
        return;
      }

      setAppState({
        modelIdInUse: conversation.modelId,
        conversationIdInUse: conversation.id,
      });
      onSelect();
    },
    [onSelect, systemModelStates, explainUnusable],
  );

  const submitRename = useCallback(
    async (conversation: Conversation, title: string) => {
      const trimmed = title.trim();
      if (trimmed && capitalize(trimmed) !== capitalize(conversation.title)) {
        try {
          await renameConversation(conversation.id, trimmed);
        } catch (error) {
          log('Failed to rename conversation', error, { capture: true });
        }
      }
      release();
    },
    [release],
  );

  const promptRename = useCallback(
    (conversation: Conversation) => {
      if (!isIOS) {
        setRenaming(conversation);
        return;
      }

      Alert.prompt(
        t('components.conversationsList.renameTitle'),
        undefined,
        [
          { text: t('common.cancel'), style: 'cancel', onPress: release },
          {
            text: t('components.conversationsList.rename'),
            isPreferred: true,
            onPress: (title?: string) =>
              submitRename(conversation, title ?? ''),
          },
        ],
        'plain-text',
        capitalize(conversation.title),
      );
    },
    [t, release, submitRename],
  );

  const updatePin = useCallback(
    async (
      conversation: Conversation,
      update: (id: number) => Promise<void>,
    ) => {
      try {
        await update(conversation.id);
      } catch (error) {
        log('Failed to update the conversation pin', error, { capture: true });
      }
      release();
    },
    [release],
  );

  const runAction = useCallback(
    ({ conversation, action }: PendingAction) => {
      switch (action) {
        case 'delete':
          confirmDelete(conversation);
          break;
        case 'rename':
          promptRename(conversation);
          break;
        case 'pin':
          updatePin(conversation, pinConversation);
          break;
        case 'unpin':
          updatePin(conversation, unpinConversation);
          break;
      }
    },
    [confirmDelete, promptRename, updatePin],
  );

  const handleMenuOpen = useCallback((conversation: Conversation) => {
    clearTimeout(releaseTimerRef.current);
    pendingActionRef.current = undefined;
    isMenuClosedRef.current = false;
    haptics.medium();
    setHighlightedId(conversation.id);
  }, []);

  const handleMenuAction = useCallback(
    (conversation: Conversation, action: ConversationMenuAction) => {
      clearTimeout(releaseTimerRef.current);
      setHighlightedId(conversation.id);

      if (isMenuClosedRef.current) {
        runAction({ conversation, action });
      } else {
        pendingActionRef.current = { conversation, action };
      }
    },
    [runAction],
  );

  // iOS only: the menu starts morphing back into the row. Without a picked
  // action, the grey goes now, so it isn't left on the row once the menu is gone.
  const handleMenuWillClose = useCallback(() => {
    if (!pendingActionRef.current) {
      release();
    }
  }, [release]);

  const handleMenuClose = useCallback(() => {
    isMenuClosedRef.current = true;
    const pending = pendingActionRef.current;
    pendingActionRef.current = undefined;

    if (pending) {
      runAction(pending);
    } else {
      releaseTimerRef.current = setTimeout(
        release,
        RELEASE_DELAY_AFTER_MENU_CLOSE_MS,
      );
    }
  }, [runAction, release]);

  const handleRenameSubmit = useCallback(
    (title: string) => {
      if (renaming) {
        submitRename(renaming, title);
      }
      setRenaming(undefined);
    },
    [renaming, submitRename],
  );

  const handleRenameCancel = useCallback(() => {
    setRenaming(undefined);
    release();
  }, [release]);

  const listExtraData = useMemo(
    () => ({ highlightedId, systemModelStates }),
    [highlightedId, systemModelStates],
  );

  const renderItem = useCallback<ListRenderItem<Conversation>>(
    ({ item }) => (
      <ConversationListItem
        conversation={item}
        isSelected={item.id === selectedId}
        isHighlighted={item.id === highlightedId}
        isDisabled={!isModelUsable(item.modelId, systemModelStates)}
        onPress={handleConversationPress}
        onMenuOpen={handleMenuOpen}
        onMenuWillClose={handleMenuWillClose}
        onMenuClose={handleMenuClose}
        onMenuAction={handleMenuAction}
      />
    ),
    [
      selectedId,
      highlightedId,
      systemModelStates,
      handleConversationPress,
      handleMenuOpen,
      handleMenuWillClose,
      handleMenuClose,
      handleMenuAction,
    ],
  );

  return (
    <>
      <Text style={[styles.header, { color: colors.onSurfaceVariant }]}>
        {t('components.conversationsList.recent')}
      </Text>
      <FlatList
        style={styles.listContainer}
        contentContainerStyle={[
          styles.contentContainerStyle,
          { paddingBottom: bottomInset },
        ]}
        // Keeps the scroll bar itself out from under the button too (iOS).
        scrollIndicatorInsets={{ bottom: bottomInset }}
        data={visibleConversations}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
        extraData={listExtraData}
        keyExtractor={conversation => conversation.id.toString()}
        renderItem={renderItem}
        ListEmptyComponent={
          <Text style={[styles.emptyText, { color: colors.onSurface }]}>
            {query
              ? t('components.conversationsList.noResults', {
                  query: searchQuery.trim(),
                })
              : t('components.conversationsList.noConversations')}
          </Text>
        }
      />
      {!isIOS && (
        <RenameConversationDialog
          title={renaming ? capitalize(renaming.title) : undefined}
          onSubmit={handleRenameSubmit}
          onCancel={handleRenameCancel}
        />
      )}
    </>
  );
};
