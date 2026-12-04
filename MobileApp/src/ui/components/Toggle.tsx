import { StyleSheet, Switch, View } from 'react-native';
import { fixedColors, MIN_TOUCH, space, useColors } from '../theme';
import { Text } from './Text';

export function Toggle({ label, detail, value, onChange, disabled }: { label: string; detail?: string; value: boolean; onChange: (v: boolean) => void; disabled?: boolean }) {
  const colors = useColors();
  return (
    <View style={styles.row}>
      <View style={styles.body}>
        <Text variant="label">{label}</Text>
        {detail ? (
          <Text variant="small" muted>
            {detail}
          </Text>
        ) : null}
      </View>
      <Switch
        accessibilityLabel={label}
        accessibilityHint={detail}
        value={value}
        onValueChange={onChange}
        disabled={disabled}
        trackColor={{ true: colors.primary, false: colors.border }}
        ios_backgroundColor={colors.border}
        thumbColor={fixedColors.white}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  row: { minHeight: MIN_TOUCH, flexDirection: 'row', alignItems: 'center', gap: space.md, paddingVertical: space.sm },
  body: { flex: 1, gap: space.xxs },
});
