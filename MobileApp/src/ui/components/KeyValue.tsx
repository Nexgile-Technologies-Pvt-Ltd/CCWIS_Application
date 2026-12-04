import { StyleSheet, useWindowDimensions, View } from 'react-native';
import { space } from '../theme';
import { Text } from './Text';

/** A label and value; stacks on narrow screens or with large text. */
export function KeyValue({ label, value }: { label: string; value: string | null | undefined }) {
  const { fontScale } = useWindowDimensions();
  const stacked = fontScale >= 1.35;
  return (
    <View style={[styles.row, stacked && styles.stacked]} accessible accessibilityLabel={`${label}: ${value ?? 'Not recorded'}`}>
      <Text variant="small" muted style={!stacked && styles.label}>
        {label}
      </Text>
      <Text style={!stacked && styles.value}>{value ?? '—'}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'baseline', columnGap: space.md, rowGap: space.xxs, paddingVertical: space.xxs },
  stacked: { flexDirection: 'column', alignItems: 'stretch' },
  label: { flexBasis: '36%', minWidth: 92 },
  value: { flexBasis: '54%', flexGrow: 1, minWidth: 104 },
});
