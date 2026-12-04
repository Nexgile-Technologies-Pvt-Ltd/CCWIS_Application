import { useState, type ComponentRef, type Ref } from 'react';
import { TextInput, View, type TextInputProps } from 'react-native';
import { type as typo, makeStyles, MIN_TOUCH, radius, space, useColors } from '../theme';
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
export function Field({ label, hint, error, required, multiline, style, ref, onChangeText, onFocus, onBlur, ...rest }: FieldProps) {
  const colors = useColors();
  const styles = useStyles();
  const [focused, setFocused] = useState(false);
  // Offset the thicker outline so focusing does not move the text inside the field.
  const outlineInset = error || focused ? 1 : 0;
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
        multiline={multiline}
        // A stable handle for device tests (e2e/maestro); a screen can pass its own testID instead.
        testID={`field-${label}`}
        accessibilityLabel={label}
        accessibilityHint={error ?? hint}
        placeholderTextColor={colors.textMuted}
        selectionColor={colors.primary}
        // MOB-SEC-06: no copy-out of case content. React Native has no copy-only switch, so the
        // edit menu (copy, cut, paste, share) is hidden; dictation and typing still work.
        contextMenuHidden
        style={[
          styles.input,
          multiline && styles.multiline,
          {
            borderColor: error ? colors.error : focused ? colors.primary : colors.border,
            backgroundColor: focused || error ? colors.surface : colors.surfaceMuted,
            borderWidth: 1 + outlineInset,
            paddingHorizontal: space.md - outlineInset,
            paddingVertical: (multiline ? space.md : space.sm) - outlineInset,
          },
          style,
        ]}
        onChangeText={(t) => {
          reportActivity();
          onChangeText?.(t);
        }}
        onFocus={(e) => {
          setFocused(true);
          onFocus?.(e);
        }}
        onBlur={(e) => {
          setFocused(false);
          onBlur?.(e);
        }}
        {...rest}
      />
    </View>
  );
}

const useStyles = makeStyles((colors) => ({
  wrap: { gap: space.xs },
  input: {
    ...typo.body,
    includeFontPadding: false,
    minHeight: MIN_TOUCH,
    borderRadius: radius.md,
    color: colors.text,
  },
  multiline: { minHeight: MIN_TOUCH * 2, textAlignVertical: 'top' },
}));
