import React from 'react';
import { useStreamedMessage } from 'hooks';
import { DisplayMessage } from 'types';

import { AssistantMessage } from './AssistantMessage/AssistantMessage';
import { UserMessage } from './UserMessage/UserMessage';
import { SystemBlock } from './SystemBlock';

interface MessageListItemProps {
  message: DisplayMessage;
  isStreaming?: boolean;
  messageId?: string;
  canPlayAudio?: boolean;
  isAudioLoading?: boolean;
  isAudioPlaying?: boolean;
  onPlayAudio?: (messageId: string, text: string) => void;
  onStopAudio?: () => void;
}

export const MessageListItem: React.FC<MessageListItemProps> = ({
  message: listedMessage,
  isStreaming = false,
  messageId = '',
  canPlayAudio = false,
  isAudioLoading = false,
  isAudioPlaying = false,
  onPlayAudio,
  onStopAudio,
}) => {
  // An answer being written is read here, flush by flush, rather than handed
  // down through the list: only this row renders for it, not the whole screen.
  const message = useStreamedMessage(listedMessage);
  const { role, content } = message;

  if (role === 'user') {
    return <UserMessage message={message} />;
  } else if (role === 'assistant') {
    return (
      <AssistantMessage
        message={message}
        isStreaming={isStreaming}
        messageId={messageId}
        canPlayAudio={canPlayAudio}
        isAudioLoading={isAudioLoading}
        isAudioPlaying={isAudioPlaying}
        onPlayAudio={onPlayAudio}
        onStopAudio={onStopAudio}
      />
    );
  } else if (role === 'system') {
    return <SystemBlock content={content} />;
  }

  return null;
};
