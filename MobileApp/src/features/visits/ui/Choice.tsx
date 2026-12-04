import { Pressable, View } from 'react-native';
import { Icon, makeStyles, MIN_TOUCH, radius, space, Text, useColors } from '@/ui';

/**
 * Check boxes and radio buttons for the visit form (the web form's checkbox and radio groups), at
 * least 48 dp tall, with their role and state for VoiceOver and TalkBack.
 */
export function CheckRow({
  label,
  detail,
  checked,
  onChange,
  disabled,
}: {
  label: string;
  detail?: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
  disabled?: boolean;
}) {
  const colors = useColors();
  const styles = useStyles();
  return (
    <Pressable
      accessibilityRole="checkbox"
      accessibilityLabel={detail ? `${label}, ${detail}` : label}
      accessibilityState={{ checked, disabled: !!disabled }}
      disabled={disabled}
      onPress={() => onChange(!checked)}
      style={({ pressed }) => [styles.row, (pressed || checked) && styles.selected, disabled && styles.disabled]}
    >
      <Icon name={checked ? 'checkbox-marked' : 'checkbox-blank-outline'} color={checked ? colors.primary : colors.textMuted} size={26} />
      <View style={styles.body}>
        <Text>{label}</Text>
        {detail ? (
          <Text variant="small" muted>
            {detail}
          </Text>
        ) : null}
      </View>
    </Pressable>
  );
}

export function RadioRow({
  label,
  selected,
  onSelect,
  disabled,
}: {
  label: string;
  selected: boolean;
  onSelect: () => void;
  disabled?: boolean;
}) {
  const colors = useColors();
  const styles = useStyles();
  return (
    <Pressable
      accessibilityRole="radio"
      accessibilityLabel={label}
      accessibilityState={{ checked: selected, disabled: !!disabled }}
      disabled={disabled}
      onPress={onSelect}
      style={({ pressed }) => [styles.row, (pressed || selected) && styles.selected, disabled && styles.disabled]}
    >
      <Icon name={selected ? 'radiobox-marked' : 'radiobox-blank'} color={selected ? colors.primary : colors.textMuted} size={26} />
      <View style={styles.body}>
        <Text>{label}</Text>
      </View>
    </Pressable>
  );
}

/** A labelled group (the web form's fieldset and legend), with its required mark and error. */
export function FieldGroup({
  label,
  required,
  hint,
  error,
  children,
  testID,
}: {
  label: string;
  testID?: string;
  required?: boolean;
  hint?: string;
  error?: string | null;
  children: React.ReactNode;
}) {
  const colors = useColors();
  const styles = useStyles();
  return (
    <View style={styles.group} accessibilityRole="none" testID={testID}>
      <Text variant="label" accessibilityRole="header">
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
      <View style={[styles.options, error ? styles.optionsError : null]}>{children}</View>
    </View>
  );
}

const useStyles = makeStyles((colors) => ({
  row: { minHeight: MIN_TOUCH, flexDirection: 'row', alignItems: 'center', gap: space.md, paddingVertical: space.sm, paddingHorizontal: space.md, borderRadius: radius.md },
  selected: { backgroundColor: colors.primaryLight },
  disabled: { opacity: 0.6 },
  body: { flex: 1, gap: space.xxs },
  group: { gap: space.xs },
  options: { backgroundColor: colors.surfaceMuted, borderWidth: 1, borderColor: colors.surfaceMuted, borderRadius: radius.lg, padding: space.xs, gap: space.xxs },
  optionsError: { borderColor: colors.error, borderWidth: 2 },
}));
