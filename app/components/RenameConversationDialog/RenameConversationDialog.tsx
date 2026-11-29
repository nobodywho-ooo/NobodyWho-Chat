import React, { FC, useCallback, useEffect, useRef, useState } from 'react';
import {
  Modal,
  Pressable,
  TextInput,
  View,
  useWindowDimensions,
} from 'react-native';
import { useTranslation } from 'react-i18next';
import { useStyled } from 'hooks';

import { Text } from '../Text/Text';

import styles, { TOP_OFFSET_RATIO } from './RenameConversationDialog.styles';

interface RenameConversationDialogProps {
  title: string | undefined;
  onSubmit: (title: string) => void;
  onCancel: () => void;
}

// Android stand-in for iOS's Alert.prompt
export const RenameConversationDialog: FC<RenameConversationDialogProps> = ({
  title,
  onSubmit,
  onCancel,
}) => {
  const { t } = useTranslation();
  const { colors } = useStyled();
  const { height } = useWindowDimensions();
  const inputRef = useRef<React.ComponentRef<typeof TextInput>>(null);
  const [value, setValue] = useState(title ?? '');
  const visible = title !== undefined;

  useEffect(() => {
    if (title !== undefined) {
      setValue(title);
    }
  }, [title]);

  // autoFocus inside a Modal doesn't reliably raise the keyboard on Android
  const handleShow = useCallback(() => inputRef.current?.focus(), []);

  const trimmed = value.trim();
  const canSubmit = trimmed.length > 0;

  const handleSubmit = useCallback(() => {
    if (canSubmit) {
      onSubmit(trimmed);
    }
  }, [canSubmit, onSubmit, trimmed]);

  return (
    <Modal
      visible={visible}
      transparent
      animationType="fade"
      onShow={handleShow}
      onRequestClose={onCancel}
    >
      <View
        style={[styles.backdrop, { paddingTop: height * TOP_OFFSET_RATIO }]}
      >
        <Pressable
          style={styles.backdropPressable}
          onPress={onCancel}
          accessible={false}
        />
        <View
          style={[styles.dialog, { backgroundColor: colors.surface }]}
          accessibilityViewIsModal
        >
          <Text variant="h4" bold style={styles.title}>
            {t('components.conversationsList.renameTitle')}
          </Text>
          <TextInput
            ref={inputRef}
            value={value}
            onChangeText={setValue}
            onSubmitEditing={handleSubmit}
            placeholder={t('components.conversationsList.renamePlaceholder')}
            placeholderTextColor={colors.onSurfaceVariant}
            selectTextOnFocus
            returnKeyType="done"
            submitBehavior="blurAndSubmit"
            style={[
              styles.input,
              { color: colors.onSurface, borderBottomColor: colors.primary },
            ]}
          />
          <View style={styles.buttons}>
            <Pressable
              onPress={onCancel}
              accessibilityRole="button"
              style={styles.button}
            >
              <Text bold style={{ color: colors.primary }}>
                {t('common.cancel')}
              </Text>
            </Pressable>
            <Pressable
              onPress={handleSubmit}
              disabled={!canSubmit}
              accessibilityRole="button"
              accessibilityState={{ disabled: !canSubmit }}
              style={styles.button}
            >
              <Text
                bold
                style={{
                  color: canSubmit ? colors.primary : colors.onSurfaceDisabled,
                }}
              >
                {t('components.conversationsList.rename')}
              </Text>
            </Pressable>
          </View>
        </View>
      </View>
    </Modal>
  );
};
