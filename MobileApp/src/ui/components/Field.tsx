import type { ComponentRef, Ref } from 'react';
import { StyleSheet, TextInput, View, type TextInputProps } from 'react-native';
import { colors, MIN_TOUCH, radius, space, type as typo } from '../theme';
import { Text } from './Text';
import { reportActivity } from '@/runtime/activity';

export interface FieldProps extends TextInputProps {
  ref?: Ref<ComponentRef<typeof TextInput>>;
  label: string;
  hint?: string;
  error?: string | null;
  required?: boolean;
}

/** A labelled text input; the error is tied to the field for screen readers. */
export function Field({ label, hint, error, required, style, ref, onChangeText, ...rest }: FieldProps) {
  return (
    <View style={styles.wrap}>
      <Text variant="label">
        {label}
        {required ? <Text color={colors.error}> *</Text> : null}
      </Text>
      {hint ? (
        <Text variant="small" muted>
          {hint}
        </Text>
      ) : null}
      {error ? (
        <Text variant="small" color={colors.error} accessibilityLiveRegion="polite">
          {error}
        </Text>
      ) : null}
      <TextInput
        ref={ref}
        // A stable handle for device tests (e2e/maestro); a screen can pass its own testID instead.
        testID={`field-${label}`}
        accessibilityLabel={label}
        accessibilityHint={error ?? hint}
        placeholderTextColor={colors.textMuted}
        // MOB-SEC-06: no copy-out of case content. React Native has no copy-only switch, so the
        // edit menu (copy, cut, paste, share) is hidden; dictation and typing still work.
        contextMenuHidden
        style={[styles.input, error ? styles.inputError : null, style]}
        onChangeText={(t) => {
          reportActivity();
          onChangeText?.(t);
        }}
        {...rest}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { gap: space.xs },
  input: {
    ...typo.body,
    minHeight: MIN_TOUCH,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.sm,
    paddingHorizontal: space.md,
    paddingVertical: space.sm,
    backgroundColor: colors.surface,
    color: colors.text,
  },
  inputError: { borderColor: colors.error, borderWidth: 2 },
});
