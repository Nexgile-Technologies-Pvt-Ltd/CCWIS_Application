import { useState } from 'react';
import { Pressable, View } from 'react-native';
import { reportActivity } from '@/runtime/activity';
import { Icon, makeStyles, MIN_TOUCH, radius, space, Text, useColors } from '@/ui';

export interface Option {
  readonly key: string;
  readonly label: string;
  /** Shown, not choosable (a decision the form works out). */
  readonly disabled?: boolean;
}

function Row({ label, selected, multi, disabled, standalone, onPress }: {
  label: string;
  selected: boolean;
  multi: boolean;
  disabled?: boolean;
  standalone?: boolean;
  onPress: () => void;
}) {
  const colors = useColors();
  const styles = useStyles();
  const icon = multi ? (selected ? 'checkbox-marked' : 'checkbox-blank-outline') : selected ? 'radiobox-marked' : 'radiobox-blank';
  return (
    <Pressable
      accessibilityRole={multi ? 'checkbox' : 'radio'}
      accessibilityState={{ checked: selected, disabled: !!disabled }}
      accessibilityLabel={label}
      disabled={disabled}
      onPress={() => {
        reportActivity();
        onPress();
      }}
      style={({ pressed }) => [styles.row, standalone && styles.standalone, (pressed || selected) && styles.selected]}
    >
      <Icon name={icon} color={selected ? colors.primary : colors.textMuted} size={22} />
      <Text muted={disabled} weight={selected ? '600' : '400'} style={styles.text}>{label}</Text>
    </Pressable>
  );
}

/** One choice from a list (select, radio, rating, decision), as large radio rows. */
export function SingleChoice({
  label,
  options,
  value,
  onChange,
  required,
  error,
  hint,
  readOnly,
  clearable = true,
  compact = false,
}: {
  label: string;
  options: readonly Option[];
  value: string | number | null | undefined;
  onChange: (v: string | null) => void;
  required?: boolean;
  error?: string | null;
  hint?: string;
  readOnly?: boolean;
  clearable?: boolean;
  compact?: boolean;
}) {
  const colors = useColors();
  const styles = useStyles();
  const [open, setOpen] = useState(false);
  const current = value === null || value === undefined ? null : String(value);
  const selectedLabel = options.find((o) => o.key === current)?.label ?? current;
  return (
    <View style={styles.wrap} accessibilityRole={compact ? undefined : 'radiogroup'} accessibilityLabel={compact ? undefined : label}>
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
      {readOnly ? <Text>{selectedLabel ?? '—'}</Text> : null}
      {compact && !readOnly ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`${label}: ${selectedLabel ?? 'Select'}`}
          accessibilityState={{ expanded: open }}
          onPress={() => {
            reportActivity();
            setOpen((expanded) => !expanded);
          }}
          style={({ pressed }) => [styles.picker, error && styles.pickerError, pressed && styles.selected]}
        >
          <Text style={styles.text} muted={!selectedLabel}>{selectedLabel ?? 'Select'}</Text>
          <Icon name={open ? 'chevron-up' : 'chevron-down'} color={colors.textMuted} size={20} />
        </Pressable>
      ) : null}
      {!readOnly && (!compact || open) ? (
        <View style={styles.options}>
          {options.length === 0 ? (
            <Text variant="small" muted style={styles.none}>
              No options are on this device for this question.
            </Text>
          ) : null}
          {options.map((o) => (
            <Row
              key={o.key}
              label={o.label}
              multi={false}
              selected={current === o.key}
              disabled={o.disabled}
              onPress={() => {
                onChange(current === o.key && clearable ? null : o.key);
                if (compact) setOpen(false);
              }}
            />
          ))}
        </View>
      ) : null}
    </View>
  );
}

/** Several choices (multiselect). */
export function MultiChoice({
  label,
  options,
  value,
  onChange,
  required,
  error,
  readOnly,
}: {
  label: string;
  options: readonly Option[];
  value: readonly string[];
  onChange: (v: string[]) => void;
  required?: boolean;
  error?: string | null;
  readOnly?: boolean;
}) {
  const colors = useColors();
  const styles = useStyles();
  return (
    <View style={styles.wrap} accessibilityLabel={label}>
      <Text variant="label">
        {label}
        {required ? <Text color={colors.error}> *</Text> : null}
      </Text>
      {error ? (
        <Text variant="small" color={colors.error} accessibilityLiveRegion="polite">
          {error}
        </Text>
      ) : null}
      {readOnly ? (
        <Text>{options.filter((o) => value.includes(o.key)).map((o) => o.label).join(', ') || '—'}</Text>
      ) : (
        <View style={styles.options}>
          {options.map((o) => (
            <Row
              key={o.key}
              label={o.label}
              multi
              selected={value.includes(o.key)}
              onPress={() => onChange(value.includes(o.key) ? value.filter((v) => v !== o.key) : [...value, o.key])}
            />
          ))}
        </View>
      )}
    </View>
  );
}

/** A single tick box (checkbox field or grid cell). */
export function CheckRow({ label, value, onChange, error, readOnly }: { label: string; value: boolean; onChange: (v: boolean) => void; error?: string | null; readOnly?: boolean }) {
  const colors = useColors();
  const styles = useStyles();
  return (
    <View style={styles.wrap}>
      {error ? (
        <Text variant="small" color={colors.error} accessibilityLiveRegion="polite">
          {error}
        </Text>
      ) : null}
      <Row label={label} multi selected={value} disabled={readOnly} standalone onPress={() => onChange(!value)} />
    </View>
  );
}

const useStyles = makeStyles((colors) => ({
  wrap: { gap: space.xs },
  picker: {
    minHeight: MIN_TOUCH,
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.sm,
    paddingHorizontal: space.md,
    paddingVertical: space.sm,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.md,
    backgroundColor: colors.surface,
  },
  pickerError: { borderColor: colors.error, borderWidth: 2 },
  options: { gap: space.xxs, backgroundColor: colors.surfaceMuted, borderRadius: radius.lg, padding: space.xs },
  row: {
    minHeight: MIN_TOUCH,
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.md,
    paddingHorizontal: space.md,
    paddingVertical: space.sm,
    borderRadius: radius.md,
  },
  text: { flex: 1 },
  selected: { backgroundColor: colors.primaryLight },
  standalone: { backgroundColor: colors.surfaceMuted },
  none: { paddingVertical: space.sm },
}));
