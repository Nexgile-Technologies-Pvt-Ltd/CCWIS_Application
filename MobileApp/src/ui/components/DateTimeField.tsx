import { useState } from 'react';
import { Platform, View } from 'react-native';
import DateTimePicker, { DateTimePickerAndroid } from '@react-native-community/datetimepicker';
import { formatDate, formatDateTime, formatTime } from '@/core/util/time';
import { reportActivity } from '@/runtime/activity';
import { makeStyles, MIN_TOUCH, radius, space, useColors } from '../theme';
import { Button } from './Button';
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
      <View style={[styles.box, error ? styles.boxError : null]}>
        <Text style={styles.value} accessibilityLabel={`${label}: ${shown}`}>
          {shown}
        </Text>
        <Button kind="quiet" label={value === null ? 'Set' : 'Change'} hint={`Choose ${label.toLowerCase()}`} onPress={pick} />
        {clearable && value !== null ? <Button kind="quiet" label="Clear" onPress={() => onChange(null)} /> : null}
      </View>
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
          <Button kind="secondary" label="Done" onPress={() => setOpen(false)} />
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
}));
