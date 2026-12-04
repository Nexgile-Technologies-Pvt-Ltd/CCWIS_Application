import { Pressable, StyleSheet, View } from 'react-native';
import { colors, elevation, radius, space } from '../theme';
import { Icon } from './Icon';
import { Text } from './Text';

/**
 * A 6-digit PIN pad with large keys (at least 64 dp), dots for entered digits and a delete key.
 * Each key has a spoken label; the dots announce how many digits are entered, never which.
 */
export function PinPad({ value, onChange, length = 6, disabled }: { value: string; onChange: (v: string) => void; length?: number; disabled?: boolean }) {
  const press = (d: string) => {
    if (disabled) return;
    if (d === 'del') onChange(value.slice(0, -1));
    else if (value.length < length) onChange(value + d);
  };
  const keys = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '', '0', 'del'];
  return (
    <View style={styles.wrap}>
      <View style={styles.dots} accessible accessibilityLabel={`${value.length} of ${length} digits entered`}>
        {Array.from({ length }, (_, i) => (
          <View key={i} style={[styles.dot, i < value.length ? styles.dotOn : null]} />
        ))}
      </View>
      <View style={styles.grid}>
        {keys.map((k, i) =>
          k === '' ? (
            <View key={i} style={styles.key} />
          ) : (
            <Pressable
              key={i}
              accessibilityRole="button"
              accessibilityLabel={k === 'del' ? 'Delete last digit' : k}
              // A stable handle for device tests (maestro/): the digit alone also matches other text.
              testID={`pin-key-${k}`}
              disabled={disabled}
              onPress={() => press(k)}
              style={({ pressed }) => [styles.key, k === 'del' ? styles.keyQuiet : styles.keyFace, pressed ? styles.keyPressed : null]}
            >
              {k === 'del' ? <Icon name="backspace-outline" size={24} color={colors.primary} /> : <Text variant="metric" weight="500">{k}</Text>}
            </Pressable>
          ),
        )}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { alignItems: 'center', gap: space.xl },
  dots: { flexDirection: 'row', gap: space.md },
  dot: { width: 12, height: 12, borderRadius: radius.pill, borderWidth: 2, borderColor: colors.primary },
  dotOn: { backgroundColor: colors.primary },
  grid: { flexDirection: 'row', flexWrap: 'wrap', width: '100%', maxWidth: 280, gap: space.sm, justifyContent: 'center' },
  key: { width: '30%', minHeight: 64, alignItems: 'center', justifyContent: 'center', borderRadius: radius.lg },
  keyFace: { backgroundColor: colors.surfaceMuted, borderWidth: 1, borderColor: colors.borderLight, ...elevation.card },
  keyQuiet: { backgroundColor: 'transparent' },
  keyPressed: { backgroundColor: colors.primaryLight },
});
