import { useLayoutEffect, useRef } from 'react';
import { Pressable, View } from 'react-native';
import { elevation, makeStyles, space, useColors } from '../theme';
import { Icon } from './Icon';
import { Text } from './Text';

const keys = [
  ['1', '2', '3'],
  ['4', '5', '6'],
  ['7', '8', '9'],
  ['', '0', 'del'],
];

/**
 * A 6-digit PIN pad with large keys (at least 64 dp), dots for entered digits and a delete key.
 * Each key has a spoken label; the dots announce how many digits are entered, never which.
 */
export function PinPad({ value, onChange, length = 6, disabled }: { value: string; onChange: (v: string) => void; length?: number; disabled?: boolean }) {
  const colors = useColors();
  const styles = useStyles();
  // The digits so far, ahead of `value` until the screen draws again: when the phone is busy, two
  // taps can arrive before that, and the second must not start again from the old value (a digit
  // would be lost). It follows `value` whenever the screen changes it, such as clearing a wrong PIN.
  const typed = useRef(value);
  useLayoutEffect(() => {
    typed.current = value;
  }, [value]);
  const press = (d: string) => {
    if (disabled) return;
    const before = typed.current;
    const next = d === 'del' ? before.slice(0, -1) : before.length < length ? before + d : before;
    if (next === before) return;
    typed.current = next;
    onChange(next);
  };
  return (
    <View style={styles.wrap}>
      <View style={styles.dots} accessible accessibilityLabel={`${value.length} of ${length} digits entered`}>
        {Array.from({ length }, (_, i) => (
          <View key={i} style={[styles.dot, i < value.length ? styles.dotOn : null]} />
        ))}
      </View>
      <View style={styles.grid}>
        {keys.map((row) => (
          <View key={row[1]} style={styles.row}>
            {row.map((k) => (
              <View key={k} style={styles.column}>
                {k ? (
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={k === 'del' ? 'Delete last digit' : k}
                    // A stable handle for device tests (maestro/): the digit alone also matches other text.
                    testID={`pin-key-${k}`}
                    disabled={disabled}
                    onPress={() => press(k)}
                    style={({ pressed }) => [styles.key, k === 'del' ? styles.keyQuiet : styles.keyFace, pressed ? styles.keyPressed : null]}
                  >
                    {k === 'del' ? <Icon name="backspace-outline" size={26} color={colors.primary} /> : <Text variant="title" weight="500" style={styles.digit}>{k}</Text>}
                  </Pressable>
                ) : null}
              </View>
            ))}
          </View>
        ))}
      </View>
    </View>
  );
}

const useStyles = makeStyles((colors) => ({
  wrap: { alignItems: 'center', gap: space.xl },
  dots: { flexDirection: 'row', gap: space.md },
  dot: { width: 14, height: 14, borderRadius: 7, borderWidth: 2, borderColor: colors.primary },
  dotOn: { backgroundColor: colors.primary },
  grid: { width: '100%', maxWidth: '100%', gap: space.md },
  row: { flexDirection: 'row', gap: space.md },
  column: { flex: 1, minWidth: 0 },
  key: { minHeight: 64, alignItems: 'center', justifyContent: 'center', borderRadius: 12, borderWidth: 1, borderColor: 'transparent' },
  keyFace: { backgroundColor: colors.surface, borderColor: colors.keyBorder, ...elevation.card },
  digit: { fontSize: 26, lineHeight: 34, letterSpacing: -0.3 },
  keyQuiet: { backgroundColor: 'transparent' },
  keyPressed: { backgroundColor: colors.primaryLight },
}));
