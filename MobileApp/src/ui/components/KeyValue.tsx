import { StyleSheet, View } from 'react-native';
import { space } from '../theme';
import { Text } from './Text';

/** A label and value; stacks on narrow screens or with large text. */
export function KeyValue({ label, value }: { label: string; value: string | null | undefined }) {
  return (
    <View style={styles.row} accessible accessibilityLabel={`${label}: ${value ?? 'Not recorded'}`}>
      <Text variant="small" muted style={styles.label}>
        {label}
      </Text>
      <Text style={styles.value}>{value ?? '—'}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'baseline', columnGap: space.md, rowGap: space.xxs, paddingVertical: space.xxs },
  label: { minWidth: 120, flexShrink: 0 },
  value: { flex: 1, minWidth: 140 },
});
