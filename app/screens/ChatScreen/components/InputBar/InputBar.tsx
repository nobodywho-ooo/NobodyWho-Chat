import React, { useCallback, useMemo, useState } from 'react';
import {
  View,
  type LayoutChangeEvent,
  TextInput,
  StyleProp,
  ViewStyle,
} from 'react-native';
import { useTranslation } from 'react-i18next';
import Animated, {
  Easing,
  LinearTransition,
  ZoomIn,
  ZoomOut,
  withTiming,
  type LayoutAnimationFunction,
} from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';
import { isLiquidGlassSupported } from '@callstack/liquid-glass';
import { useStyled } from 'hooks';
import { IconButtonIconProps } from 'components';
import { haptics } from 'helpers';
import { Spacings } from 'style';

import { styles } from './InputBar.styles';
import { AttachTray, type ImageAttachSource } from './components/AttachTray';
import { ScrollEdgeFade } from './components/ScrollEdgeFade';
import { DictationButton } from './components/DictationButton';
import { FeatureButton } from './components/FeatureButton';
import { AnimatedCard } from './components/GlassCard';
import { SendButton } from './components/SendButton';
import { useAttachTrayCollapse } from './hooks/useAttachTrayCollapse';
import { useDrawerSwipeExclusion } from './hooks/useDrawerSwipeExclusion';
import { useSendAfterCollapse } from './hooks/useSendAfterCollapse';
import { useSyncedInputValue } from './hooks/useSyncedInputValue';
import type { ChatColumn } from '../../hooks/useChatColumn';

export type { ImageAttachSource };

const INPUT_BAR_TRANSITION_MS = 400;
const INPUT_BAR_EASING = Easing.out(Easing.cubic);

const inputBarChildTransition = LinearTransition.duration(
  INPUT_BAR_TRANSITION_MS,
).easing(INPUT_BAR_EASING);

// `onInputBarTransitionEnd` runs on the JS thread each time a transition of
// the input bar ends, so a send can wait for the collapse.
const makeInputBarTransition =
  (onInputBarTransitionEnd: () => void): LayoutAnimationFunction =>
  values => {
    'worklet';
    const config = {
      duration: INPUT_BAR_TRANSITION_MS,
      easing: INPUT_BAR_EASING,
    };

    return {
      initialValues: {
        originX: values.currentOriginX,
        originY:
          values.targetOriginY + values.targetHeight - values.currentHeight,
        width: values.currentWidth,
        height: values.currentHeight,
      },
      animations: {
        originX: withTiming(values.targetOriginX, config),
        originY: withTiming(values.targetOriginY, config),
        width: withTiming(values.targetWidth, config),
        height: withTiming(values.targetHeight, config),
      },
      callback: (finished: boolean) => {
        'worklet';
        if (finished) {
          scheduleOnRN(onInputBarTransitionEnd);
        }
      },
    };
  };

const featureButtonEntering = ZoomIn.duration(INPUT_BAR_TRANSITION_MS).easing(
  INPUT_BAR_EASING,
);
const featureButtonExiting = ZoomOut.duration(INPUT_BAR_TRANSITION_MS / 2);

interface InputBarProps {
  value: string;
  isStreaming: boolean;
  disabled?: boolean;
  // Sending alone is off (another conversation is loading); typing and Stop
  // still work.
  sendDisabled?: boolean;
  attachExpanded: boolean;
  onAttachExpandedChange: (expanded: boolean) => void;
  onChangeText: (text: string) => void;
  onSend: () => void;
  onStop: () => void;
  onFocus?: () => void;
  onBlur?: () => void;
  composerRef?: React.Ref<React.ComponentRef<typeof View>>;
  onComposerLayout?: (event: LayoutChangeEvent) => void;
  style?: StyleProp<ViewStyle>;
  messageStarters?: React.ReactNode;
  column?: ChatColumn;
  canAttachImage?: boolean;
  canAttachAudio?: boolean;
  imageSource?: ImageAttachSource;
  hasAudio?: boolean;
  onAttachImage?: () => void;
  onAttachCamera?: () => void;
  onAttachAudio?: () => void;
  canDictate?: boolean;
  isRecording?: boolean;
  isTranscribing?: boolean;
  onStartDictation?: () => void;
  onStopDictation?: () => void;
  webSearchEnabled?: boolean;
  webSearchUnavailableMessage?: string;
  onToggleWebSearch?: () => void;
  canThink?: boolean;
  thinkingEnabled?: boolean;
  onToggleThinking?: () => void;
  onUnavailable?: (message: string) => void;
}

const InputBarView: React.FC<InputBarProps> = ({
  value,
  isStreaming,
  disabled = false,
  sendDisabled = false,
  attachExpanded,
  onAttachExpandedChange,
  onChangeText,
  onSend,
  onStop,
  onFocus,
  onBlur,
  composerRef,
  onComposerLayout,
  style,
  messageStarters,
  column,
  canAttachImage = false,
  canAttachAudio = false,
  imageSource,
  hasAudio = false,
  onAttachImage,
  onAttachCamera,
  onAttachAudio,
  canDictate = false,
  isRecording = false,
  isTranscribing = false,
  onStartDictation,
  onStopDictation,
  webSearchEnabled = false,
  webSearchUnavailableMessage,
  onToggleWebSearch,
  canThink = false,
  thinkingEnabled = false,
  onToggleThinking,
  onUnavailable,
}) => {
  const { t } = useTranslation();
  const { colors } = useStyled();

  const [focused, setFocused] = useState(false);

  const { sending, startSend, onInputBarTransitionEnd } =
    useSendAfterCollapse(onSend);
  const textInputValue = sending ? '' : value;
  const inputBarTransition = useMemo(
    () => makeInputBarTransition(onInputBarTransitionEnd),
    [onInputBarTransitionEnd],
  );

  const { inputKey, handleChangeText } = useSyncedInputValue(
    textInputValue,
    onChangeText,
  );

  const [focusedInputKey, setFocusedInputKey] = useState(inputKey);
  if (focusedInputKey !== inputKey) {
    setFocusedInputKey(inputKey);

    if (textInputValue === '') {
      setFocused(false);
    }
  }
  const handleLayout = useDrawerSwipeExclusion();

  const featuresDisabled = disabled || isStreaming || sending;

  const canAttach = canAttachImage || canAttachAudio;
  const expanded = canAttach && attachExpanded;
  const hasImage = imageSource !== undefined;
  const hasAttachment = hasImage || hasAudio;
  const compact = sending || (!focused && textInputValue === '');

  const opaqueBarStyle = !isLiquidGlassSupported && [
    styles.opaqueCard,
    {
      backgroundColor: colors.surface,
      borderColor: focused ? colors.borderFocused : colors.border,
    },
  ];

  const columnPadding = column && {
    paddingLeft: column.paddingLeft,
    paddingRight: column.paddingRight,
  };

  useAttachTrayCollapse({
    attachExpanded,
    canAttach,
    hasImage,
    hasAudio,
    onAttachExpandedChange,
  });

  const handleFocus = useCallback(() => {
    setFocused(true);
    onFocus?.();
  }, [onFocus]);

  const handleBlur = useCallback(() => {
    setFocused(false);
    onBlur?.();
  }, [onBlur]);

  const handleAttachPress = () => {
    haptics.medium();
    onAttachExpandedChange(!attachExpanded);
  };

  const handleThinkingPress = () => {
    haptics.medium();
    onToggleThinking?.();
  };

  const handleWebSearchPress = () => {
    haptics.medium();
    onToggleWebSearch?.();
  };

  const handleSend = () => {
    if (attachExpanded) {
      onAttachExpandedChange(false);
    }

    if (compact || value.trim() === '') {
      onSend();
      return;
    }

    startSend();
  };

  let attachIcon: IconButtonIconProps = {
    iosIconName: 'plus',
    androidIconName: 'add',
  };

  if (expanded) {
    attachIcon = { iosIconName: 'xmark', androidIconName: 'close' };
  } else if (hasAttachment) {
    attachIcon = { iosIconName: 'paperclip', androidIconName: 'attach_file' };
  }

  return (
    <View style={styles.mainContainer} onLayout={handleLayout}>
      {messageStarters}
      {expanded && (
        <View style={columnPadding}>
          <AttachTray
            canAttachImage={canAttachImage}
            canAttachAudio={canAttachAudio}
            imageSource={imageSource}
            hasAudio={hasAudio}
            disabled={featuresDisabled}
            onAttachImage={onAttachImage}
            onAttachCamera={onAttachCamera}
            onAttachAudio={onAttachAudio}
            onUnavailable={onUnavailable}
          />
        </View>
      )}
      <View
        ref={composerRef}
        onLayout={onComposerLayout}
        style={[
          styles.inputFieldContainer,
          column && {
            paddingLeft: Spacings.md + column.paddingLeft,
            paddingRight: Spacings.md + column.paddingRight,
          },
          style,
          !isLiquidGlassSupported && { backgroundColor: colors.surface },
        ]}
      >
        <ScrollEdgeFade />
        <AnimatedCard
          layout={inputBarTransition}
          style={[styles.bar, !compact && styles.barExpanded, opaqueBarStyle]}
        >
          <Animated.View
            layout={inputBarChildTransition}
            style={[
              styles.textInputContainer,
              compact && styles.textInputContainerCompact,
            ]}
          >
            <TextInput
              key={inputKey}
              autoFocus={focused && textInputValue !== ''}
              style={[
                styles.textInput,
                compact && styles.textInputCompact,
                { color: colors.onSurface },
              ]}
              placeholder={t('components.inputBar.placeholder')}
              placeholderTextColor="#999"
              value={textInputValue}
              editable={!disabled && !isStreaming && !sending}
              onChangeText={handleChangeText}
              onFocus={handleFocus}
              onBlur={handleBlur}
              multiline
            />
          </Animated.View>
          <Animated.View
            layout={inputBarChildTransition}
            pointerEvents="box-none"
            style={styles.buttonRow}
          >
            <FeatureButton
              icon={attachIcon}
              accessibilityLabel={t(
                expanded
                  ? 'components.inputBar.closeAttach'
                  : 'components.inputBar.attach',
              )}
              active={!expanded && hasAttachment}
              unavailable={!canAttach}
              unavailableMessage={t('components.inputBar.attachUnavailable')}
              onUnavailable={onUnavailable}
              disabled={featuresDisabled}
              onPress={handleAttachPress}
              style={styles.iconButtonSpacing}
            />
            {!compact && (
              <>
                <Animated.View
                  entering={featureButtonEntering}
                  exiting={featureButtonExiting}
                >
                  <FeatureButton
                    icon={{
                      iosIconName: 'lightbulb',
                      androidIconName: 'lightbulb',
                    }}
                    accessibilityLabel={t('components.inputBar.thinking')}
                    active={thinkingEnabled}
                    selected={thinkingEnabled}
                    unavailable={!canThink}
                    unavailableMessage={t(
                      'components.inputBar.thinkingUnavailable',
                    )}
                    onUnavailable={onUnavailable}
                    disabled={featuresDisabled}
                    onPress={handleThinkingPress}
                    testID="thinking-toggle"
                    style={styles.iconButtonSpacing}
                  />
                </Animated.View>
                <Animated.View
                  entering={featureButtonEntering}
                  exiting={featureButtonExiting}
                >
                  <FeatureButton
                    icon={{
                      iosIconName: 'globe',
                      androidIconName: 'language',
                    }}
                    accessibilityLabel={t('components.inputBar.webSearch')}
                    active={webSearchEnabled}
                    selected={webSearchEnabled}
                    unavailable={webSearchUnavailableMessage !== undefined}
                    unavailableMessage={webSearchUnavailableMessage}
                    onUnavailable={onUnavailable}
                    disabled={featuresDisabled}
                    onPress={handleWebSearchPress}
                    testID="web-search-toggle"
                  />
                </Animated.View>
              </>
            )}
            <View style={styles.buttonRowSpacer} pointerEvents="none" />
            <DictationButton
              available={canDictate}
              isRecording={isRecording}
              isTranscribing={isTranscribing}
              isStreaming={isStreaming}
              disabled={disabled || sending}
              onStart={onStartDictation}
              onStop={onStopDictation}
              onUnavailable={onUnavailable}
            />
            <SendButton
              isStreaming={isStreaming}
              disabled={
                disabled ||
                (sendDisabled && !isStreaming) ||
                isRecording ||
                isTranscribing ||
                sending
              }
              value={textInputValue}
              onSend={handleSend}
              onStop={onStop}
            />
          </Animated.View>
        </AnimatedCard>
      </View>
    </View>
  );
};

// Memoized: ChatScreen re-renders on every streamed token, and none of that
// reaches the bar — its props keep their identity for the length of a turn.
export const InputBar = React.memo(InputBarView);
