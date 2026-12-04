import { useState } from 'react';
import { View } from 'react-native';
import { Button, makeStyles, MIN_TOUCH, radius, space, Text, useColors } from '@/ui';
import { RadioRow } from './Choice';

/**
 * A single choice from a code table (the web form's select: contact type, contact location). The
 * current value shows in the field; Choose opens the list in place, so it works with large text and
 * screen readers without a modal.
 */
export function OptionPicker({
  label,
  value,
  options,
  onChange,
  required,
  error,
  disabled,
  placeholder = 'Select',
}: {
  label: string;
  value: string | null;
  options: readonly { key: string; label: string }[];
  onChange: (key: string | null) => void;
  required?: boolean;
  error?: string | null;
  disabled?: boolean;
  placeholder?: string;
}) {
  const colors = useColors();
  const styles = useStyles();
  const [open, setOpen] = useState(false);
  const current = options.find((o) => o.key === value)?.label ?? (value ? value : null);
  return (
    <View style={styles.wrap}>
      <Text variant="label">
        {label}
        {required ? <Text color={colors.error}> *</Text> : null}
      </Text>
      {error ? (
        <Text variant="small" color={colors.error} accessibilityLiveRegion="polite">
          {error}
        </Text>
      ) : null}
      <View style={[styles.box, error ? styles.boxError : null]}>
        <Text style={styles.value} muted={!current} accessibilityLabel={`${label}: ${current ?? placeholder}`}>
          {current ?? placeholder}
        </Text>
        {!disabled ? (
          <Button
            kind="quiet"
            label={open ? 'Close' : current ? 'Change' : 'Choose'}
            accessibilityLabel={`${open ? 'Close' : current ? 'Change' : 'Choose'} ${label.toLowerCase()}`}
            onPress={() => setOpen((o) => !o)}
            accessibilityState={{ expanded: open }}
          />
        ) : null}
      </View>
      {open && !disabled ? (
        <View style={styles.list} accessibilityRole="radiogroup" accessibilityLabel={label}>
          {options.map((o) => (
            <RadioRow
              key={o.key}
              label={o.label}
              selected={o.key === value}
              onSelect={() => {
                onChange(o.key);
                setOpen(false);
              }}
            />
          ))}
          {!required && value ? (
            <Button
              kind="quiet"
              label="Clear"
              accessibilityLabel={`Clear ${label.toLowerCase()}`}
              onPress={() => {
                onChange(null);
                setOpen(false);
              }}
            />
          ) : null}
        </View>
      ) : null}
    </View>
  );
}

const useStyles = makeStyles((colors) => ({
  wrap: { gap: space.xs },
  box: {
    minHeight: MIN_TOUCH,
    flexDirection: 'row',
    alignItems: 'center',
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.sm,
    paddingLeft: space.md,
    backgroundColor: colors.surface,
  },
  boxError: { borderColor: colors.error, borderWidth: 2 },
  value: { flex: 1 },
  list: { backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.borderLight, borderRadius: radius.md, paddingVertical: space.xs },
}));
