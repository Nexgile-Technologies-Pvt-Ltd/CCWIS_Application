import { useState } from 'react';
import { Platform, Pressable, View } from 'react-native';
import DateTimePicker, { DateTimePickerAndroid } from '@react-native-community/datetimepicker';
import { formatDate, formatDateTime, formatTime } from '@/core/util/time';
import { reportActivity } from '@/runtime/activity';
import { makeStyles, MIN_TOUCH, radius, space, useColors } from '../theme';
import { Button } from './Button';
import { Icon } from './Icon';
import { Text } from './Text';

type Mode = 'date' | 'time' | 'datetime';

/**
 * A date and/or time in the agency's time zone (visit dates follow it, Project Documentation §3).
 * Android opens the system dialogs (date, then time); iOS shows the inline picker under the field.
 */
export function DateTimeField({
  label,
  value,
  onChange,
  mode = 'datetime',
  timeZone,
  required,
  error,
  hint,
  minimumDate,
  maximumDate,
  clearable,
  stackActions = false,
  compact = false,
}: {
  label: string;
  value: number | null;
  onChange: (ms: number | null) => void;
  mode?: Mode;
  timeZone: string;
  required?: boolean;
  error?: string | null;
  hint?: string;
  minimumDate?: Date;
  maximumDate?: Date;
  clearable?: boolean;
  stackActions?: boolean;
  compact?: boolean;
}) {
  const colors = useColors();
  const styles = useStyles();
  const [open, setOpen] = useState(false);
  const [openedAt] = useState(() => Date.now());
  const shown =
    value === null ? 'Not set' : mode === 'date' ? formatDate(value, timeZone) : mode === 'time' ? formatTime(value, timeZone) : formatDateTime(value, timeZone);
  const current = new Date(value ?? openedAt);
  const limits = { ...(minimumDate ? { minimumDate } : {}), ...(maximumDate ? { maximumDate } : {}) };

  const pick = () => {
    reportActivity();
    if (Platform.OS !== 'android') {
      setOpen((o) => !o);
      return;
    }
    const first: 'date' | 'time' = mode === 'time' ? 'time' : 'date';
    DateTimePickerAndroid.open({
      value: current,
      mode: first,
      timeZoneName: timeZone,
      ...limits,
      onValueChange: (_e, d) => {
        if (mode !== 'datetime') return onChange(d.getTime());
        DateTimePickerAndroid.open({
          value: d,
          mode: 'time',
          timeZoneName: timeZone,
          onValueChange: (_e2, t) => onChange(t.getTime()),
        });
      },
    });
  };

  const buttons = (
    <>
      <Button
        kind={stackActions ? 'secondary' : 'quiet'}
        label={value === null ? 'Set' : 'Change'}
        hint={`Choose ${label.toLowerCase()}`}
        style={stackActions ? styles.stackedButton : undefined}
        onPress={pick}
      />
      {clearable && value !== null ? (
        <Button kind="quiet" label="Clear" style={stackActions ? styles.stackedButton : undefined} onPress={() => onChange(null)} />
      ) : null}
    </>
  );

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
      {compact ? (
        <View style={styles.compactRow}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`${label}: ${shown}`}
            accessibilityHint={`Choose ${label.toLowerCase()}`}
            onPress={pick}
            style={({ pressed }) => [styles.compactPicker, error && styles.boxError, pressed && styles.pressed]}
          >
            <Text style={styles.compactValue} muted={value === null}>{shown}</Text>
            <Icon name={mode === 'time' ? 'clock-outline' : 'calendar-outline'} color={colors.textMuted} size={20} />
          </Pressable>
          {clearable && value !== null ? (
            <Button kind="quiet" icon="close" iconOnly label={`Clear ${label.toLowerCase()}`} onPress={() => onChange(null)} />
          ) : null}
        </View>
      ) : (
        <View style={[styles.box, stackActions && styles.stackedBox, error && styles.boxError]}>
          <Text style={stackActions ? styles.stackedValue : styles.value} accessibilityLabel={`${label}: ${shown}`}>
            {shown}
          </Text>
          {stackActions ? <View style={styles.stackedActions}>{buttons}</View> : buttons}
        </View>
      )}
      {open && Platform.OS !== 'android' ? (
        <View>
          <DateTimePicker
            value={current}
            mode={mode}
            display={mode === 'time' ? 'spinner' : 'inline'}
            timeZoneName={timeZone}
            {...limits}
            onValueChange={(_e, d) => {
              reportActivity();
              onChange(d.getTime());
            }}
          />
          <Button kind="secondary" label="Done" block={stackActions || compact} onPress={() => setOpen(false)} />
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
    flexWrap: 'wrap',
    alignItems: 'center',
    columnGap: space.xs,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.md,
    paddingStart: space.md,
    backgroundColor: colors.surfaceMuted,
  },
  boxError: { borderColor: colors.error, borderWidth: 2, paddingStart: space.md - 1 },
  value: { flexBasis: 120, flexGrow: 1, paddingVertical: space.sm },
  stackedBox: { flexDirection: 'column', flexWrap: 'nowrap', alignItems: 'stretch', padding: space.md, gap: space.sm },
  stackedValue: { fontWeight: '600' },
  stackedActions: { flexDirection: 'row', flexWrap: 'wrap', gap: space.xs },
  stackedButton: { flexBasis: 96, flexGrow: 1 },
  compactRow: { flexDirection: 'row', alignItems: 'center', gap: space.xxs },
  compactPicker: {
    flex: 1,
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
  compactValue: { flex: 1 },
  pressed: { backgroundColor: colors.primaryLight },
}));
