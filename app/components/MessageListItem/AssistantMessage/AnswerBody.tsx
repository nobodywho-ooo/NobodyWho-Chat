import React, { useMemo, useState } from 'react';
import { View } from 'react-native';
import {
  EnrichedMarkdownText,
  type MarkdownStyle,
} from 'react-native-enriched-markdown';
import { StreamdownText } from 'react-native-streamdown';
import { splitStreamingMarkdown } from 'helpers';
import { useIsDrawerMoving } from 'hooks';
import type { AttributedBlock } from 'services';

import { WebSourceBadge } from './WebSearch';

import styles from './AssistantMessage.styles';

// A finished block keeps its props, so it doesn't render again as the answer grows.
const StreamedBlock = React.memo(StreamdownText);

interface AnswerBodyProps {
  text: string;
  isStreaming: boolean;
  blocks: AttributedBlock[] | null;
  markdownStyle: MarkdownStyle;
  onLinkPress: (event: { url: string }) => void;
}

export const AnswerBody: React.FC<AnswerBodyProps> = ({
  text,
  isStreaming,
  blocks,
  markdownStyle,
  onLinkPress,
}) => {
  const isDrawerMoving = useIsDrawerMoving();
  const [streamed, setStreamed] = useState(isStreaming);

  if (isStreaming && !streamed) {
    setStreamed(true);
  }

  const parts = useMemo(
    () => (streamed ? splitStreamingMarkdown(text) : null),
    [streamed, text],
  );

  if (text.length === 0) {
    return null;
  }

  // A finished answer with web sources is drawn with a badge per block instead.
  if (parts !== null && (isStreaming || blocks === null)) {
    return (
      <>
        {parts.map((part, index) => {
          const last = index === parts.length - 1;
          const live = isStreaming && last;

          return (
            <StreamedBlock
              key={index}
              containerStyle={styles.streamdownContainer}
              flavor="github"
              markdown={part}
              markdownStyle={markdownStyle}
              onLinkPress={onLinkPress}
              allowTrailingMargin={!last}
              streamingAnimation={live}
              selectable={!live && !isDrawerMoving}
            />
          );
        })}
      </>
    );
  }

  return (
    <>
      {(blocks ?? [{ text, source: null }]).map((block, index) => (
        <View key={`${index}-${block.source?.url ?? 'none'}`}>
          <EnrichedMarkdownText
            containerStyle={styles.streamdownContainer}
            flavor="github"
            markdown={block.text}
            markdownStyle={markdownStyle}
            onLinkPress={onLinkPress}
            selectable={!isDrawerMoving}
          />
          {block.source && <WebSourceBadge source={block.source} />}
        </View>
      ))}
    </>
  );
};
