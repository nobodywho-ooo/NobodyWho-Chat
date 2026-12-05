import { useCallback, useMemo } from 'react';
import { DEFAULT_ASSISTANT_CONFIG, getAppState, setAppState } from 'database';
import { log } from 'helpers';
import { useAppState, useHeldWhile } from 'hooks';
import { useAiService } from 'services';

import type { ChatThinkingOptions } from './useChatGeneration';

export const useThinkingToggle = ({
  hold = false,
}: { hold?: boolean } = {}) => {
  const service = useAiService();
  const chatCanThink = useHeldWhile(service.chatCanThink, hold);
  const chatThinkOpen = useHeldWhile(service.chatThinkOpen, hold);
  const thinkingOn = (useAppState().assistantConfig ?? DEFAULT_ASSISTANT_CONFIG)
    .thinking;

  const thinking = useMemo<ChatThinkingOptions>(
    () => ({ enabled: chatCanThink && thinkingOn, open: chatThinkOpen }),
    [chatCanThink, thinkingOn, chatThinkOpen],
  );

  const toggle = useCallback((): boolean => {
    const config = getAppState().assistantConfig ?? DEFAULT_ASSISTANT_CONFIG;
    const next = !config.thinking;

    setAppState({
      assistantConfig: { ...config, thinking: next },
    }).catch(error => log('useThinkingToggle saving failed', error));

    return next;
  }, []);

  return { thinking, canThink: chatCanThink, toggle };
};
